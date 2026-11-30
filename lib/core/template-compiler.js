/**
 * Template Compiler - Optimized Op-Based Architecture
 *
 * Key optimizations:
 * 1. Static subtrees are pre-built as DOM at compile time (cloned on instantiation)
 * 2. Flat op-based structure minimizes runtime branching
 * 3. Fine-grained reactive rendering via template-renderer.js
 *
 * @module core/template-compiler
 */

import { OP } from './template.js';
import { htmlParse } from './html-parser.js';

/**
 * Template cache - keyed by statics array reference (HTM-style O(1) lookup).
 * A WeakMap: an entry lives exactly as long as its call site's strings array,
 * so there is nothing to evict and a template never recompiles.
 * @type {WeakMap<TemplateStringsArray, Object>}
 */
let templateCache = new WeakMap();
/** Entries added since the last clear (WeakMap has no size; for tests). */
let templateCacheCount = 0;

/**
 * Compile a template string into an optimized op-based structure
 * @param {TemplateStringsArray} strings - Template literal string parts
 * @returns {Object} Compiled template with ops and pre-built statics
 */
export function compileTemplate(strings) {
    // Debug logging - enable with window.__TEMPLATE_DEBUG__ = true
    const DEBUG = typeof window !== 'undefined' && window.__TEMPLATE_DEBUG__;

    // HTM-style cache lookup using array reference
    const cached = templateCache.get(strings);
    if (cached) {
        if (DEBUG) console.log('[TEMPLATE] cache HIT', { stringsId: strings[0]?.slice(0, 50) });
        return cached;
    }

    if (DEBUG) console.log('[TEMPLATE] cache MISS - compiling', { stringsId: strings[0]?.slice(0, 50), strings: [...strings] });

    // Parse directly using custom HTML parser (single pass, no markers needed)
    const parsed = htmlParse(strings);
    const compiled = buildOpTree(parsed);

    // Identity anchor: the statics array is engine-guaranteed stable per
    // call site and can never be evicted. Recompiling after a cache eviction
    // produces a structurally identical tree; stamping the statics (root)
    // and (statics, index) (direct children, used as keyed-row _src) lets
    // isSameCompiled/isSameStructure treat the recompile as the SAME
    // template, so live components update values in place instead of being
    // fully re-instantiated (losing focus/scroll/input state).
    compiled._statics = strings;
    if (Array.isArray(compiled.children)) {
        for (let i = 0; i < compiled.children.length; i++) {
            const child = compiled.children[i];
            if (child && typeof child === 'object') {
                child._statics = strings;
                child._staticsIndex = i;
            }
        }
    }

    templateCache.set(strings, compiled);
    templateCacheCount++;
    return compiled;
}

let buildStatic = null;
/** The renderer's own builder: a static subtree is instantiated once, by the one path that builds elements. */
export function setStaticBuilder(fn) { buildStatic = fn; }

/**
 * Build optimized op tree from parsed structure.
 * A fully static subtree becomes one OP.STATIC, its DOM built on first use by the renderer's builder.
 */
function buildOpTree(node, inStatic = false) {
    if (!node) return null;

    // SECURITY: <script> elements are never allowed in component templates -
    // a script created via createElement (which instantiation does) EXECUTES
    // when connected, unlike innerHTML-parsed scripts. The parser handles
    // <script> syntax (for tooling that shares it, e.g. the template lint),
    // but the compiler drops the element. Use external modules, or
    // <script type="application/json"> in the PAGE with json-* hydration.
    if (node.type === 'element' && node.tag === 'script') {
        console.warn('[template] Removed a <script> element - scripts are not allowed in component templates');
        return null;
    }

    // Check if entire subtree is static (no dynamic slots)
    if (!inStatic && isFullyStatic(node)) {
        // Built on first use and cloned for each instantiation
        const src = buildOpTree(node, true);
        let dom;
        return {
            op: OP.STATIC,
            get template() { return dom !== undefined ? dom : (dom = buildStatic(src)); },
            type: 'fragment',
            children: [],
            isStatic: true
        };
    }

    if (node.type === 'text') {
        if (node.slot !== undefined) {
            return {
                op: OP.SLOT,
                index: node.slot,
                context: node.context || 'content',
                type: 'text'
            };
        }
        return {
            op: OP.TEXT,
            value: node.value,
            type: 'text',
            isStatic: true
        };
    }

    if (node.type === 'fragment') {
        const children = (node.children || [])
            .map(child => buildOpTree(child, inStatic))
            .filter(Boolean);

        return {
            op: OP.FRAGMENT,
            children,
            wrapped: node.wrapped,
            fromEach: node.fromEach,
            key: node.key,
            type: 'fragment',
            isStatic: children.every(c => c.isStatic)
        };
    }

    if (node.type === 'element') {
        // Only the spec-based hyphen rule is compiled in. Registry membership is
        // deliberately NOT recorded here: the compile cache is keyed on `strings`
        // identity and is never invalidated by defineComponent(), so a template
        // compiled before registration would be frozen as "native" forever. The
        // renderer reads the registry at instantiation, and at dispatch for the
        // decisions that must survive a registration later still.
        const isCustomTag = node.tag.includes('-');

        // Separate static props from dynamic props
        const staticProps = {};
        const dynamicProps = [];

        for (const [name, attrDef] of Object.entries(node.attrs || {})) {
            if (attrDef.value !== undefined && attrDef.slot === undefined &&
                attrDef.slots === undefined && attrDef.xModel === undefined &&
                attrDef.refName === undefined) {
                // Fully static prop
                staticProps[name] = attrDef.value;
            } else {
                // Dynamic prop - needs runtime resolution
                dynamicProps.push({ name, def: attrDef });
            }
        }

        // Pre-process events
        const events = [];
        for (const [eventName, eventDef] of Object.entries(node.events || {})) {
            events.push({ name: eventName, def: eventDef });
        }

        // Build children ops
        const children = (node.children || [])
            .map(child => buildOpTree(child, inStatic))
            .filter(Boolean);

        return {
            op: OP.ELEMENT,
            tag: node.tag,
            staticProps,
            dynamicProps,
            events,
            children,
            isCustomTag,
            key: node.key,
            type: 'element',
            isStatic: dynamicProps.length === 0 && events.length === 0 &&
                      children.every(c => c.isStatic)
        };
    }

    return null;
}

/**
 * Check if a node subtree is fully static (no dynamic slots)
 * @param {boolean} [inSvg=false] - inside <svg>, where a hyphenated tag is an
 *   SVG element rather than a custom element (same rule as the renderer's
 *   isCustomTag). Explicit arrows below: `.every(isFullyStatic)` would pass
 *   the array index here.
 */
function isFullyStatic(node, inSvg = false) {
    if (!node) return true;

    if (node.type === 'text') {
        return node.slot === undefined;
    }

    if (node.type === 'fragment') {
        return (node.children || []).every(c => isFullyStatic(c, inSvg));
    }

    if (node.type === 'element') {
        // <script> must reach buildOpTree's element handling, which drops it -
        // pre-building it into a static DOM subtree would sneak it past the ban
        if (node.tag === 'script') {
            return false;
        }

        // A custom element is never static. Tag shape, not the registry: the
        // compile cache outlives registration, so a registry answer taken here
        // would freeze whatever was true when the template was first seen.
        if (!inSvg && node.tag.includes('-')) {
            return false;
        }

        // Elements with slot attribute need to remain as ops for slot extraction
        // (so template-renderer can detect the slot name and separate children)
        if (node.attrs && node.attrs.slot) {
            return false;
        }

        // model-filter resolves a method on the rendering component
        if (node.attrs && node.attrs['model-filter']) {
            return false;
        }

        // Check attrs for any dynamic content
        for (const attrDef of Object.values(node.attrs || {})) {
            if (attrDef.slot !== undefined || attrDef.slots !== undefined ||
                attrDef.xModel !== undefined || attrDef.refName !== undefined) {
                return false;
            }
        }

        // Check events - any event makes it non-static (needs component context)
        if (Object.keys(node.events || {}).length > 0) {
            return false;
        }

        // Check children
        const svg = inSvg || node.tag === 'svg';
        return (node.children || []).every(c => isFullyStatic(c, svg));
    }

    return true;
}

/**
 * Clear template cache
 */
export function clearTemplateCache() {
    templateCache = new WeakMap();
    templateCacheCount = 0;
}

/**
 * Does nothing: the cache is a WeakMap and frees itself.
 * @deprecated Kept for 1.x callers.
 */
export function pruneTemplateCache() {}

/**
 * Templates compiled since the last clear (for tests)
 */
export function getTemplateCacheSize() {
    return templateCacheCount;
}
