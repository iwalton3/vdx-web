/**
 * Component System
 * Web Components-based system with fine-grained reactive rendering
 */

import { STATE_FIELD, STATE_FIELD_KEYS, registerFrameFlush, registerNextRenderFlush, collectUpdateErrors, reactive, flushEffects, hasPendingEffects, isFlushingEffects, computed, withoutTracking, isReactive, nextRender, holdNextRender, releaseNextRender, throwLater, track } from './reactivity.js';
import { loopBreaker, getStopEpoch, LOOP_DEFER } from './loop-breaker.js';
import { classToOptions, constructInstance } from './component-class.js';
import { createTask } from './task.js';
import { STORE_BRAND } from './store.js';
import { afterCommit, flushDOMUpdates, hasPendingDOMUpdates, dropPendingDOMUpdates, SETTLE_ALL, retireSettleQueue, settleAhead } from './template-renderer.js';
import { createPropSpec, parseAttributes, RESERVED_PROP_NAMES, INTERNAL_NAMES, isLive } from './component-props.js';
import { scheduleRender, mountTemplate } from './component-render.js';

// Debug hooks - can be set by debug-enable.js. Only the propSet hook has
// call sites; the old renderCycle/vnode hooks died with the pre-fine-grained
// renderer and are no longer accepted.

export const componentDefinitions = new Map();

// ============================================================================
// Batched Rendering
// ============================================================================
// All rendering is driven by fine-grained reactive effects (see the
// computeEffect / slot effects created in connectedCallback). Coordination
// across components happens through effect ownership and depth-sorted
// flushing in reactivity.js, not through DOM-tree walking:
//
//   this.state.a = 1;  // Queues effects
//   this.state.b = 2;  // Same batch
//   this.state.c = 3;  // Same batch
//   // Effects flush once (microtask), DOM commits on the next microtask

/**
 * Internal function to flush all pending updates synchronously.
 * Flushes: reactive effects -> DOM updates
 */
let drainDepth = 0, drainStopped = false, nestedFrom = null;
const quiet = (until) => !hasPendingEffects() && !hasPendingDOMUpdates(until);
// A drain's commit passes, counted by the loop breaker once per pass (loop-breaker.js)
const commitRounds = { _loopName: 'the commit' };
function flushAll(source = 'flushSync', ask = true, until = SETTLE_ALL) {
    // A loop stop unwinds the whole drain: enclosing calls return, nested flushSync() calls
    // return without flushing, and the outermost clears it.
    if (drainStopped) return;
    // Too deep: this flushSync does not recurse - its work stays queued and the enclosing
    // drain finishes it flat. Logged once, when the drain ends.
    if (drainDepth >= MAX_FLUSH_NESTING) { nestedFrom = nestedFrom || source; return; }
    drainDepth++;
    let first;
    try {
        // Finish the work, then throw the first error to whoever asked (`ask`: a
        // flushSync caller; the commit has nobody, its errors go on a timer)
        first = collectUpdateErrors(() => {
            // at entry only: later rounds' effects are renders this drain's commit caused
            if (until) settleAhead(until);
            if (drainStopped) return;   // else this dead pass counts toward the next window
            // Until quiet: a DOM commit delivers child props, which queue the child's
            // effects, whose commit may reach a grandchild. A loop is ended by the loop
            // breaker, not here.
            for (;;) {
                // an empty flush is not a pass; inside a running effect flush only DOM writes can be
                // drained (flushEffects() is a no-op there), as nextRender's commit counts
                if (isFlushingEffects() ? !hasPendingDOMUpdates(until) : quiet(until)) return;
                if (loopBreaker.trigger(commitRounds)) return;   // stopped, or deferred: the resume drains
                flushEffects();
                flushDOMUpdates(until);
                if (drainStopped) return;
                // Inside a running flush (flushSync from an effect) flushEffects() is a
                // no-op and the outer flush drains the rest: one pass, as in 1.2.
                if (isFlushingEffects() || quiet(until)) return;
            }
        }, ask);
    } finally {
        if (--drainDepth === 0) endDrain();
    }
    if (first) throw first.error;
}
function endDrain() {
    if (nestedFrom && !drainStopped) console.error('[VDX] ' + nestedFrom + ': flushSync nested more than ' + MAX_FLUSH_NESTING + ' deep - finished without nesting further');
    drainStopped = false; nestedFrom = null;
}
// A loop stop (loop-breaker.js, a circuit breaker): no repair, and
// nothing promised after it beyond the loop ending and new work running. Nothing is named or
// disposed; everything pending is dropped, and the error is thrown on a timer (window.onerror),
// never to a flushSync() caller: enclosing drains return. The stop calls no renderError(); the app's onLoopStop handler runs, or the built-in
// message shows.
let loopHandler = null;
/** The app's handler for a loop stop, in place of the built-in message: called for every stop
 *  with (error) on a timer, alongside the log and the error thrown on a timer. If it throws, or the promise it
 *  returns rejects, the message is shown. It stays registered; null removes it */
export function onLoopStop(fn) { loopHandler = typeof fn === 'function' ? fn : null; }
const LOOP_TEXT = 'A critical error in the application occurred. If you are an end user, try reloading the page or contact the website owner if this continues. (Details are in the console.)';
let loopMessage = null;
/** The built-in message: one element, page-wide, until reload. Appended at the
 *  stop, synchronously - nothing queued, so a later stop cannot retire it - and plain DOM,
 *  so nothing renders or counts it. Never throws from the stop */
function showLoopMessage() {
    try {
        // the root before createElement: the node probes' document stub returns another element
        const root = typeof document === 'object' && document && (document.body || document.documentElement);
        if (!root) return;
        let m = loopMessage;
        if (m && m.isConnected) {
            // hidden with hidePopover(): connected, but display:none. `:popover-open` throws
            // where the Popover API is missing, so only where it exists
            if (typeof m.showPopover === 'function' && !m.matches(':popover-open')) m.showPopover();
            return;
        }
        if (!m) {
            m = loopMessage = document.createElement('div');
            m.setAttribute('role', 'alert');
            m.setAttribute('data-vdx-loop-stop', '');
            m.textContent = LOOP_TEXT;
            // CSSOM writes hold under a strict style-src, and override the UA popover defaults
            const s = m.style;
            s.position = 'fixed'; s.top = '0'; s.left = '0'; s.right = '0'; s.bottom = 'auto';
            s.width = 'auto'; s.height = 'auto'; s.margin = '0'; s.border = '0'; s.boxSizing = 'border-box';
            s.padding = '10px 16px'; s.background = '#fff'; s.color = '#b00020';
            s.font = '14px system-ui, sans-serif'; s.textAlign = 'center'; s.zIndex = '2147483647';
        }
        // the top layer where it exists, as lib/overlay.js: above dropdowns and an open modal
        const top = typeof m.showPopover === 'function';
        if (top) m.setAttribute('popover', 'manual');
        root.appendChild(m);
        if (top) m.showPopover();
    } catch (e) { /* the stop still logs and throws */ }
}
loopBreaker.onTrip((error) => {
    console.error(error.message);
    retireSettleQueue();
    dropPendingDOMUpdates();
    if (drainDepth > 0) drainStopped = true;
    if (loopHandler) {
        // every stop; the message only if the handler fails, so an
        // error page that itself loops is the app's to keep plain. A timer, not a continuation:
        // a second stop retires the settle queue. A throw or rejection still reaches window.onerror
        const fn = loopHandler;
        setTimeout(() => {
            try {
                const r = fn(error);
                if (r && typeof r.then === 'function') r.then(null, (e) => { showLoopMessage(); throwLater(e); });
            } catch (e) { showLoopMessage(); throw e; }
        });
    } else showLoopMessage();
    // a timer, never the flushSync() caller: the loop is not that caller's error
    throwLater(error);
    return true;
});
// A parent handler's flushSync chain overflowed the stack at 44 levels (measured on
// 1.2 and 1.3); any number here is a guess at stack room
const MAX_FLUSH_NESTING = 10;
// The write commit (no continuations), or a continuation's own microtask (through it)
registerFrameFlush((until) => { flushAll('commit', false, until || null); });
// after a deferral (loop-breaker.js): everything left, continuations included
loopBreaker.onResume(() => { flushAll('commit', false, SETTLE_ALL); });
// nextRender's commit: one commit pass a round, as on 1.2, not a full drain - a full drain
// re-checks before the mount microtask of a branch it opened, and `await nextRender()` then
// misses that component's mounted() write. At a loop stop
// nextRender resolves, the rest dropped.
registerNextRenderFlush(() => {
    if (!hasPendingDOMUpdates()) return 'idle';
    const verdict = loopBreaker.trigger(commitRounds);
    if (verdict) return verdict === LOOP_DEFER ? 'deferred' : 'stopped';
    drainDepth++;
    let stopped;
    try {
        collectUpdateErrors(flushDOMUpdates, false);
    } finally {
        stopped = drainStopped;
        if (--drainDepth === 0) endDrain();
    }
    return stopped ? 'stopped' : 'worked';
});

/**
 * Force all pending renders and DOM updates to complete synchronously.
 * Alias for flushSync() without a callback - use when you need DOM to be current.
 */
export const flushRenders = () => flushAll();   // zero-arg: an event passed in is not the error's source

/**
 * Execute a function and immediately flush any pending renders.
 * Use this when you need synchronous DOM updates after state changes,
 * such as when measuring elements or interacting with focus.
 *
 * Similar to React's flushSync() - use sparingly as it bypasses batching.
 *
 * @param {Function} fn - Function to execute (typically contains state updates)
 * @returns {any} Return value of the function
 *
 * @example
 * // Scroll to bottom after adding an item
 * flushSync(() => {
 *   this.state.items.push(newItem);
 * });
 * this.refs.container.scrollTop = this.refs.container.scrollHeight;
 *
 * @example
 * // Focus an input after showing it
 * flushSync(() => {
 *   this.state.showInput = true;
 * });
 * this.refs.input.focus();
 *
 * @example
 * // Measure element after state change
 * flushSync(() => {
 *   this.state.expanded = true;
 * });
 * const height = this.refs.panel.offsetHeight;
 */
export function flushSync(fn) {
    const result = fn();
    flushAll();
    return result;
}

let debugPropSetHook = null;

export function setDebugComponentHooks(hooks) {
    debugPropSetHook = hooks.propSet;
}

// Cache for processed component styles (tag name -> processed CSS string)
const processedStylesCache = new Map();

/**
 * Strip CSS comments from a string
 * @param {string} css - CSS string potentially containing comments
 * @returns {string} CSS with comments removed
 */
function stripCSSComments(css) {
    let result = '';
    let i = 0;
    const len = css.length;

    while (i < len) {
        // Check for comment start
        if (css[i] === '/' && i + 1 < len && css[i + 1] === '*') {
            // Skip until comment end
            i += 2;
            while (i < len - 1 && !(css[i] === '*' && css[i + 1] === '/')) {
                i++;
            }
            i += 2; // Skip the */
            // Add a space to prevent tokens from merging
            result += ' ';
        } else {
            result += css[i];
            i++;
        }
    }

    return result;
}

/**
 * Namespace keyframes in CSS to prevent conflicts between components
 * Also updates animation/animation-name properties to reference the namespaced names
 * @param {string} css - CSS string
 * @param {string} tagName - Component tag name for namespacing
 * @returns {string} CSS with namespaced keyframes
 */
function namespaceKeyframes(css, tagName) {
    // Find all keyframe names defined in this CSS
    const keyframeNames = new Set();
    const keyframeRegex = /@(?:-webkit-)?keyframes\s+([a-zA-Z_][\w-]*)/g;
    let match;

    while ((match = keyframeRegex.exec(css)) !== null) {
        keyframeNames.add(match[1]);
    }

    if (keyframeNames.size === 0) {
        return css;
    }

    // Create namespace prefix from tag name (e.g., 'cl-button' -> 'cl-button--')
    const prefix = tagName + '--';

    // Replace keyframe definitions
    let result = css.replace(
        /@(-webkit-)?keyframes\s+([a-zA-Z_][\w-]*)/g,
        (match, webkit, name) => {
            if (keyframeNames.has(name)) {
                return `@${webkit || ''}keyframes ${prefix}${name}`;
            }
            return match;
        }
    );

    // Replace animation and animation-name references
    // This handles: animation: name 1s; animation-name: name;
    for (const name of keyframeNames) {
        // Match animation-name: name or animation: name (with various formats)
        // Be careful not to replace partial matches (e.g., 'spin' in 'spinner')
        const animationRegex = new RegExp(
            `(animation(?:-name)?\\s*:[^;]*?)\\b(${name})\\b`,
            'g'
        );
        result = result.replace(animationRegex, `$1${prefix}${name}`);
    }

    return result;
}

/**
 * Expand :host selectors to the tag name:
 *   :host             → tagName
 *   :host(X)          → tagNameX
 *   :host-context(X)  → tagName:is(X *)  - under an ancestor matching X. Ancestor-only
 *                       (:host(X) covers the element itself); tag-first so scopeSelector
 *                       sees it as already scoped.
 * Parens are matched by depth: X nests, e.g. :host(:not(:is(.a, .b))).
 */
function expandHost(css, tagName) {
    let out = '';
    let i = 0;
    for (;;) {
        const at = css.indexOf(':host', i);
        if (at === -1) return out + css.slice(i);
        out += css.slice(i, at);
        let j = at + 5;
        const isContext = css.startsWith('-context(', j);
        if (isContext) {
            j += 8;
        } else if (/[-\w]/.test(css[j] ?? '')) {
            out += ':host';
            i = j;
            continue;
        }
        let arg = null;
        if (css[j] === '(') {
            let depth = 0;
            let k = j;
            for (; k < css.length; k++) {
                if (css[k] === '(') depth++;
                else if (css[k] === ')' && --depth === 0) break;
            }
            arg = css.slice(j + 1, k).trim();
            j = k + 1;
        }
        out += isContext ? `${tagName}:is(${arg} *)` : tagName + (arg ?? '');
        i = j;
    }
}

/**
 * The body of a { } block starting just after its '{': [body, index after the '}'].
 * Quoted strings are copied whole, so a '}' in `content: "}"` does not end the block.
 */
function readBlock(css, i) {
    let depth = 1, body = '';
    while (i < css.length) {
        const ch = css[i];
        if (ch === '"' || ch === "'") {
            let j = i + 1;
            while (j < css.length && css[j] !== ch) j += css[j] === '\\' ? 2 : 1;
            body += css.slice(i, j + 1);
            i = j + 1;
            continue;
        }
        if (ch === '{') depth++;
        else if (ch === '}' && --depth === 0) return [body, i + 1];
        body += ch;
        i++;
    }
    return [body, i];
}

// At-rules whose block holds declarations or keyframe stops, never selectors
const UNSCOPED_AT_RULE = /^@(-webkit-)?(keyframes|font-face|property|page|counter-style|font-feature-values)\b/i;

/**
 * Scope component styles to prevent leakage to other components
 * Transforms selectors to be prefixed with component tag name
 *
 * Strategy: Prefix selectors with tag name using descendant combinator.
 * This allows styling nested elements within the component, but prevents
 * styles from affecting other custom components (which have hyphenated tag names).
 *
 * Example:
 *   Input:  "button { color: blue; }"
 *   Output: "x-select-box button { color: blue; }"
 *
 * This means:
 * - ✅ Styles apply to <button> inside x-select-box
 * - ✅ Styles apply to nested <div><button></div> inside x-select-box
 * - ❌ Styles DON'T apply to <my-other-component> inside x-select-box
 *
 * @param {string} css - Raw CSS from component
 * @param {string} tagName - Component tag name (e.g., 'x-select-box')
 * @returns {string} Scoped CSS
 */
function scopeComponentStyles(css, tagName) {
    let result = '';
    let i = 0;

    // Strip comments first to avoid parsing issues
    css = stripCSSComments(css);

    // Namespace keyframes to prevent conflicts between components
    css = namespaceKeyframes(css, tagName);

    css = expandHost(css, tagName);

    const len = css.length;

    while (i < len) {
        // Skip whitespace
        while (i < len && /\s/.test(css[i])) {
            result += css[i];
            i++;
        }

        if (i >= len) break;

        // Check for @-rules (media queries, keyframes, etc.)
        if (css[i] === '@') {
            // The prelude ends at its block's '{', or at ';' for a statement
            // at-rule (@import, @layer a, b;), which passes through as is
            let j = i;
            while (j < len && css[j] !== '{' && css[j] !== ';') {
                j++;
            }
            if (css[j] !== '{') {
                result += css.substring(i, j + 1);
                i = j + 1;
                continue;
            }

            // Add the @-rule declaration (e.g., "@media screen and (max-width: 600px)")
            const atRuleDecl = css.substring(i, j);
            result += css.substring(i, j + 1);
            const [atRuleBody, next] = readBlock(css, j + 1);
            i = next;

            // @media, @supports, @layer x { } hold rules and are scoped;
            // @keyframes, @font-face and the like hold no selectors
            result += UNSCOPED_AT_RULE.test(atRuleDecl) ? atRuleBody : scopeComponentStyles(atRuleBody, tagName);
            result += '}';
            continue;
        }

        // Regular rule: find selector and body
        let selector = '';
        while (i < len && css[i] !== '{') {
            selector += css[i];
            i++;
        }

        selector = selector.trim();
        if (!selector) {
            if (i < len) {
                result += css[i];
                i++;
            }
            continue;
        }

        // Skip the opening brace
        if (i < len && css[i] === '{') {
            i++;
        }

        // Find the rule body
        let body;
        [body, i] = readBlock(css, i);

        // Scope the selector
        const scopedSelector = scopeSelector(selector, tagName);
        result += `${scopedSelector} { ${body} }\n`;
    }

    return result;
}

/**
 * Split a selector list on top-level commas only. A naive split(',') breaks
 * selectors with commas inside functional pseudo-classes (:is(a, b),
 * :not(.x, .y)) or quoted attribute values ([data-x="a,b"]).
 * @param {string} selector - CSS selector list
 * @returns {string[]} Individual selectors
 */
function splitSelectorList(selector) {
    const parts = [];
    let depth = 0;
    let quote = null;
    let start = 0;
    for (let i = 0; i < selector.length; i++) {
        const ch = selector[i];
        if (quote) {
            if (ch === quote && selector[i - 1] !== '\\') quote = null;
        } else if (ch === '"' || ch === "'") {
            quote = ch;
        } else if (ch === '(' || ch === '[') {
            depth++;
        } else if (ch === ')' || ch === ']') {
            if (depth > 0) depth--;
        } else if (ch === ',' && depth === 0) {
            parts.push(selector.slice(start, i));
            start = i + 1;
        }
    }
    parts.push(selector.slice(start));
    return parts;
}

/**
 * Scope a single selector (or comma-separated selectors)
 * @param {string} selector - CSS selector(s)
 * @param {string} tagName - Component tag name
 * @returns {string} Scoped selector(s)
 */
function scopeSelector(selector, tagName) {
    const selectors = splitSelectorList(selector).map(s => s.trim());

    return selectors.map(sel => {
        // Don't scope special selectors
        if (sel === '*' || sel === 'body' || sel === 'html' || sel.startsWith('@')) {
            return sel;
        }

        // Already scoped: starts with the tag name followed by a selector
        // boundary. The boundary check matters - a bare prefix test would
        // treat a LONGER tag name as scoped ('cl-avatar-group ...' inside
        // cl-avatar's styles) and leak those rules globally.
        if (sel.startsWith(tagName)) {
            const next = sel[tagName.length];
            if (next === undefined || /[\s>+~.:#[(]/.test(next)) {
                return sel;
            }
        }

        // Scope with descendant combinator
        // This allows styling nested elements but prevents leakage to other components
        return `${tagName} ${sel}`;
    }).join(', ');
}

/**
 * Define a custom component
 */
// DOM Element/Node/EventTarget methods that the framework itself calls on the
// element during rendering and teardown. Because a component's methods are bound
// directly onto the custom element (this[name] = method.bind(this)), a method
// named after one of these SHADOWS the native method and silently breaks the
// framework (e.g. teardown calls element.remove() and hits the user's method).
// Curated on purpose: structural/tree-mutation, attribute, and event methods
// only. Behavioral methods a component might legitimately override (focus, blur,
// click, scrollIntoView, animate, ...) are deliberately excluded.
const DOM_RESERVED_METHODS = new Set([
    // tree mutation / teardown
    'remove', 'append', 'prepend', 'before', 'after', 'replaceWith',
    'replaceChildren', 'appendChild', 'removeChild', 'insertBefore',
    'replaceChild', 'cloneNode', 'normalize', 'contains',
    // insertion
    'insertAdjacentElement', 'insertAdjacentHTML', 'insertAdjacentText',
    // traversal / query the framework relies on
    'closest', 'matches', 'querySelector', 'querySelectorAll', 'getRootNode',
    // attributes
    'getAttribute', 'setAttribute', 'removeAttribute', 'toggleAttribute',
    'hasAttribute', 'hasAttributes', 'getAttributeNames', 'getAttributeNode',
    'setAttributeNode', 'removeAttributeNode',
    // events
    'addEventListener', 'removeEventListener', 'dispatchEvent'
]);

/**
 * Definition-time guards. A method or computed named after a structural,
 * attribute or event DOM method would be bound onto the element and shadow the
 * native one, breaking the framework in ways that are miserable to debug -
 * throw. Props are only warned about elsewhere: some (id, title, hidden)
 * intentionally reflect to attributes, and props are not bound as callables.
 * A method sharing a prop's name is a silent corruption bug: methods are
 * installed with `this[name] = fn`, which FIRES the prop's setter, so the
 * method never lands and the prop holds a function - throw.
 */
function validateDefinition(name, options) {
    for (const collection of ['methods', 'computed']) {
        if (!options[collection]) continue;
        for (const memberName of Object.keys(options[collection])) {
            if (DOM_RESERVED_METHODS.has(memberName)) {
                const kind = collection === 'methods' ? 'method' : 'computed';
                throw new Error(
                    `[${name}] ${kind} "${memberName}" would shadow the native DOM method ` +
                    `Element.${memberName}() and break rendering - rename it`
                );
            }
        }
    }
    if (options.props) {
        for (const propName of Object.keys(options.props)) {
            if (INTERNAL_NAMES.has(propName)) warnInternalName(name, 'Prop', propName);
        }
    }
    if (options.props && options.methods) {
        for (const methodName of Object.keys(options.methods)) {
            if (Object.prototype.hasOwnProperty.call(options.props, methodName)) {
                throw new Error(
                    `[${name}] method "${methodName}" clashes with a prop with the same name - rename one`
                );
            }
        }
    }
}

/** Computed names, minus the ones colliding with a prop, method, or reserved name (warned, skipped). */
function validComputedNames(name, options) {
    const names = [];
    if (!options.computed) return names;
    for (const [cname, getter] of Object.entries(options.computed)) {
        if (typeof getter !== 'function') {
            console.warn(`[${name}] Skipping computed "${cname}" - must be a plain function`);
            continue;
        }
        if (RESERVED_PROP_NAMES.has(cname) || cname === 'children' || cname === 'slots' || cname === 'style' ||
            (options.props && cname in options.props) ||
            (options.methods && cname in options.methods)) {
            console.warn(`[${name}] Skipping computed "${cname}" - name conflicts with a prop, method, or reserved name`);
            continue;
        }
        names.push(cname);
    }
    return names;
}

/**
 * Capture light DOM as the live nodes themselves, once, before the first
 * render. Serialising through innerHTML and parsing back made copies: a
 * listener the page or a parent template had put on a child was gone, and a
 * nested component came back as a new instance. The nodes are detached here
 * and placed by the template through props.children - a nested component
 * takes its reconnect path when that happens, not a fresh construction.
 */
function captureLightDom(el) {
    if (el.childNodes.length === 0) return;
    const defaultChildren = [];
    const namedSlots = {};
    for (const child of Array.from(el.childNodes)) {
        if (child.nodeType === Node.ELEMENT_NODE) {
            const slotName = child.getAttribute('slot');
            if (slotName) {
                child.removeAttribute('slot');
                if (!namedSlots[slotName]) namedSlots[slotName] = [];
                namedSlots[slotName].push(child);
            } else {
                defaultChildren.push(child);
            }
        } else if (child.nodeType === Node.COMMENT_NODE ||
                   (child.nodeType === Node.TEXT_NODE && /[^ \t\n\f\r]/.test(child.textContent))) {
            // A comment is kept: when a parent template wrote a slot straight
            // between the tags, the comment is that slot's placeholder, and
            // the parent's effect inserts every later value after it. Dropping
            // it left the effect anchored to a detached node. Whitespace-only
            // text is dropped, as always (HTML's whitespace: a nonbreaking space is text).
            defaultChildren.push(child);
        }
    }
    el.textContent = '';   // not Element.replaceChildren, which needs Chrome 86 / Firefox 78 (above the README's floor)
    if (defaultChildren.length > 0 || Object.keys(namedSlots).length > 0) {
        el.props.children = defaultChildren;
        el.props.slots = namedSlots;
    }
}

/** Let marked initial-state values (linked()) install themselves; once per element. */
function installStateFields(el, state) {
    let host;
    for (const key of Object.keys(state)) {
        const v = state[key];
        if (v !== null && typeof v === 'object' && v[STATE_FIELD]) {
            // track(): a tracked read of "a prop changed". onProps(fn): fn runs after
            // every prop commit, connected or not, before propsChanged
            if (!host) host = {
                track: () => track(el._propsVersion, 'v'),
                onProps: (fn) => { (el._onProps || (el._onProps = [])).push(fn); },
                // fn(true) at each connect, fn(false) at each disconnect
                onConnect: (fn) => { (el._onConnect || (el._onConnect = [])).push(fn); },
                mounted: () => !!el._isMounted
            };
            v[STATE_FIELD](state, key, host);
            if (!state[STATE_FIELD_KEYS]) Object.defineProperty(state, STATE_FIELD_KEYS, { value: new Set() });
            state[STATE_FIELD_KEYS].add(key);
        }
    }
    return state;
}

function warnInternalName(name, kind, key) {
    console.warn(`[VDX] <${name}>: ${kind} "${key}" uses a name the framework keeps on the element - rename it; the framework's value and yours overwrite each other.`);
}

// An element with a member named then is a thenable: `await el`, a promise resolved with it, and
// whenMounted() call it as then(resolve, reject) and wait on it
function warnThenable(name) {
    console.warn(`[VDX] <${name}>: a member named "then" makes the element a thenable - awaiting it, resolving a promise with it, or whenMounted() calls then(resolve, reject). Use another name.`);
}

/**
 * Run a class-authored component's constructor with `this` bound to the
 * element (see component-class.js). Deferred to first connect deliberately,
 * unlike data(): constructor(props) sees real prop values.
 */
function runClassConstructor(el, options, name) {
    // Snapshot own properties so class fields (which appear during
    // construction) can be told apart from pre-existing properties
    const ownBefore = new Set(Object.getOwnPropertyNames(el));
    // Once per class: fields are the same on every instance. A field over an internal the element
    // constructor already set is in ownBefore, so compare values, not keys. _pchg is skipped: a
    // constructor's own prop write creates it, indistinguishable from a field (a miss, not a false warning)
    let internalsBefore;
    if (!options._internalsChecked) {
        options._internalsChecked = true;
        internalsBefore = new Map();
        for (const key of INTERNAL_NAMES) {
            if (key !== '_pchg') internalsBefore.set(key, Object.prototype.hasOwnProperty.call(el, key) ? el[key] : INTERNAL_NAMES);
        }
    }
    constructInstance(el, options._class);
    if (internalsBefore) {
        for (const [key, before] of internalsBefore) {
            if (Object.prototype.hasOwnProperty.call(el, key) && el[key] !== before) warnInternalName(name, 'Class field', key);
        }
    }
    if (!options._thenChecked) {
        options._thenChecked = true;
        if (Object.prototype.hasOwnProperty.call(el, 'then')) warnThenable(name);
    }

    // Class fields land as own properties via [[DefineOwnProperty]], which
    // would shadow the prototype prop accessors (and the native style/children
    // APIs). Remove them - prop defaults belong in `static props`.
    for (const key of Object.getOwnPropertyNames(el)) {
        if (ownBefore.has(key)) continue;
        const isDeclaredProp = options.props &&
            Object.prototype.hasOwnProperty.call(options.props, key);
        if (isDeclaredProp || key === 'children' || key === 'slots' || key === 'style') {
            delete el[key];
            console.warn(
                `[${name}] Class field "${key}" conflicts with a ` +
                `${isDeclaredProp ? 'declared prop' : 'reserved property'} and was removed - ` +
                'set prop defaults in static props instead'
            );
        }
    }

    // The constructor assigned a plain object to this.state - wrap it now
    // (replaces the placeholder from the element constructor)
    if (!isReactive(el.state)) {
        el.state = reactive(installStateFields(el, el.state || {}));
    }
}

/**
 * Create the component's computeds table (per connect; disposed on disconnect).
 * Each entry is a stub that materializes the real computed on its FIRST READ
 * (v2, D9), so getters run lazily and in read order, not declaration
 * order. Materialization happens under withoutTracking so the computed is
 * root-owned (not a child of the reading render effect), then .get() runs in
 * the reader's context so the reader subscribes.
 */
function createComputeds(component, options, computedNames) {
    const table = component._computeds = {};
    component._gettersRun = true;
    for (const cname of computedNames) {
        let materializing = false;
        const stub = {
            materialize() {
                // A getter that reads itself (directly or via a cycle) during
                // its first run sees undefined instead of recursing here.
                if (materializing) return undefined;
                materializing = true;
                let c;
                try {
                    c = withoutTracking(() => materializeComputed(component, options.computed[cname]));
                } finally {
                    materializing = false;
                }
                if (component._computeds !== table) {
                    // Disconnected during the first run: don't leak it.
                    c.dispose();
                    return undefined;
                }
                table[cname] = c;
                return c;
            },
            get() {
                const c = stub.materialize();
                return c ? c.get() : undefined;
            },
            dispose() {}
        };
        table[cname] = stub;
    }
}

// Per-component stack of "did this first run touch props" flags. props is a
// plain object (invalidation rides on _propsVersion) so props reads are
// invisible to the tracker; instrument it while any first run is in flight.
// An inner first run marks outer flags too - harmless, the outer one then
// stays cached and depends on the inner computed anyway.
function materializeComputed(component, getter) {
    let probe = component.__propsProbe;
    if (!probe) {
        const realProps = component.props;
        probe = component.__propsProbe = { flags: [], realProps };
        Object.defineProperty(component, 'props', {
            get() { for (const f of probe.flags) f.touched = true; return realProps; },
            configurable: true,
            enumerable: true
        });
    }
    const flag = { touched: false };
    probe.flags.push(flag);
    let c;
    try {
        c = computed(() => {
            if (component._propsVersion) track(component._propsVersion, 'v');
            return getter.call(component);
        });
    } finally {
        probe.flags.pop();
        if (probe.flags.length === 0) {
            component.__propsProbe = null;
            Object.defineProperty(component, 'props', {
                value: probe.realProps,
                writable: true,
                configurable: true,
                enumerable: true
            });
        }
    }

    // Footgun lessener: a getter that tracked no reactive dependency
    // beyond the props version - and never touched props - can never
    // be invalidated; a cached computed would return its first value
    // forever. Fall back to re-evaluating on every read. Decided on the
    // first READ, not at connect - so a getter branching on a non-reactive
    // field is per-read or cached depending on where it is first read.
    if (!flag.touched && c._depCount() <= 1) {
        c.dispose();
        c = {
            get: () => getter.call(component),
            dispose() {}
        };
    }
    return c;
}

/** Scoped component styles into document.head, once per tag. */
function injectStyles(el, options) {
    if (!options.styles || el._stylesInjected) return;
    const styleId = `component-styles-${options.name || el.tagName}`;
    const tagName = el.tagName.toLowerCase();
    if (!document.getElementById(styleId)) {
        let processedStyles = processedStylesCache.get(tagName);
        if (!processedStyles) {
            processedStyles = scopeComponentStyles(options.styles, tagName);
            processedStylesCache.set(tagName, processedStyles);
        }
        const styleEl = document.createElement('style');
        styleEl.id = styleId;
        styleEl.textContent = processedStyles;
        document.head.appendChild(styleEl);
    }
    el._stylesInjected = true;
}

/**
 * The changes that reached `el` before its mounted() ran (template-renderer.js deferDelivery):
 * one propsChanged each, in write order, each with its own old value. A call is skipped when its
 * prop changed since by a write not in this queue (the hook's, an earlier replayed handler's, or
 * one made while detached): re-checked per call. A handler that leaves the element not live, or
 * moves it, leaves the rest for the next connection. A call queued before a loop stop is dropped, detached
 * or not: each entry carries the stop epoch it was queued in. Errors go to a
 * timer: nobody called this.
 */
function replayEarly(el, gen) {
    const q = el._early;
    if (!q) return;
    const last = Object.create(null);
    for (const e of q) last[e[0]] = e[3];
    // el._early stays the one holder while this runs: the detached-write filter
    // (component-props.js) must see the rest, or a handler's detached write misses it
    while (el._early) {
        // live, not only mounted (isLive)
        if (!isLive(el) || el._connectGen !== gen) return;   // the rest stays queued
        const e = el._early.shift();
        if (!el._early.length) el._early = null;
        const [k, value, old, , epoch] = e;
        if (epoch !== getStopEpoch()) continue;   // queued before a loop stop: dropped
        if (el._pchg[k] !== last[k] || typeof el.propsChanged !== 'function') continue;
        try { el.propsChanged(k, value, old); } catch (e) { throwLater(e); }
    }
}

export function defineComponent(name, options) {
    // Identity of this definition (the user's class or options object) -
    // used to keep re-registration of the same definition silent
    const source = options;

    // Class-authored components: translate the class into the options format
    // (see component-class.js). The class is an authoring surface - at
    // runtime `this` is the custom element, exactly as with options.
    if (typeof options === 'function') {
        options = classToOptions(options);
    }

    validateDefinition(name, options);

    // Everything about how a prop value gets in - name maps, the undefined
    // rule, the attribute mirror, the one write, the one notify - lives in
    // component-props.js as a spec closed over this definition's options.
    const spec = createPropSpec(options, name);
    const reservedNames = RESERVED_PROP_NAMES;
    const { attrToProp } = spec;

    const computedNames = validComputedNames(name, options);

    class Component extends HTMLElement {
        constructor() {
            super();

            // Store props (always include children and slots, even if empty)
            // children is always an array of default slot children
            // slots is an object with named slot children
            // Initialized BEFORE data() so code in data() (e.g. option
            // factories passed to helpers like createWindowing) can safely
            // read this.props - values arrive later, but the object exists
            this.props = {
                children: [],
                slots: {}
            };

            // Props version cell for fine-grained prop tracking: a plain cell, read
            // with track() and bumped with trigger() (settleProps). Before state: a
            // linked() field in data() tracks it
            this._propsVersion = { v: 0 };

            // Initialize reactive state
            this.state = reactive(options.data ? installStateFields(this, options.data.call(this)) : {});



            // Initialize stores (direct references to store state for fine-grained reactivity)
            if (options.stores) {
                this.stores = {};
                for (const [storeName, store] of Object.entries(options.stores)) {
                    if (store && store[STORE_BRAND]) {
                        // Class-based Store: expose the INSTANCE so state fields
                        // (promoted accessors), computed getters, and methods all
                        // hang off this.stores.name. Field reads still track
                        // fine-grained (they forward to the reactive .state).
                        if (store._checkFieldShadow) store._checkFieldShadow();
                        this.stores[storeName] = store;
                    } else {
                        // Legacy createStore: use store state directly - templates
                        // access this.stores.name.property, tracking only the
                        // specific properties accessed (fine-grained updates).
                        this.stores[storeName] = store.state;
                    }
                }
            }

            // Initialize refs container
            this.refs = {};

            // Bind all methods to this instance
            if (options.methods) {
                for (const [name, method] of Object.entries(options.methods)) {
                    this[name] = method.bind(this);
                }
            }

            // Bind propsChanged hook if defined
            if (options.propsChanged) {
                this.propsChanged = options.propsChanged.bind(this);
            }

            // Lifecycle flags
            this._isMounted = false;
            this._isDestroyed = false;
            this._suppressAttributeChange = false;

            // Per-connect generation counter. Custom elements fire
            // disconnect->reconnect SYNCHRONOUSLY when moved in the DOM
            // (drag-reorder, re-parenting, list re-keying); a same-task move
            // resets _isMounted/_isDestroyed before microtasks queued by the
            // previous connect run, defeating those guards. Every continuation
            // queued during a connect captures the generation and bails if a
            // newer connect has happened since.
            this._connectGen = 0;
            // True once the mounted() microtask for the CURRENT connect has
            // completed - unmounted() is only delivered when its mounted()
            // actually ran (lifecycle pairing).
            this._mountedHookRan = false;
            // Light-DOM children are captured exactly once (first connect).
            // On reconnect the element's innerHTML is its own previous
            // rendered output - re-capturing would corrupt props.children.
            this._childrenCaptured = false;
            // Tasks from this.createTask(): cancelled (NOT disposed) at each
            // disconnect so in-flight runs abort but the task stays usable if
            // the element reconnects.
            this._boundTasks = [];

            // Cleanup functions
            this._cleanups = [];

            // First-render-complete promise (for whenMounted): resolves after
            // the initial render AND mounted() hook complete. whenMounted()
            // waiters await this to know a matched child is fully ready.
            this._ready = new Promise(resolve => { this._resolveReady = resolve; });
            // Resolvers fired when this element disconnects (whenMounted races
            // these to resolve null if the waiter unmounts first).
            this._unmountResolvers = [];
        }

        /**
         * Emit a change event for x-model binding
         * Handles all the boilerplate: stopPropagation, update prop, emit CustomEvent
         * @param {Event} e - The original event (will have propagation stopped)
         * @param {*} value - The new value to emit
         * @param {string} [propName] - Ignored in 1.3
         *   (it still works in all of 1.x).
         */
        emitChange(e, value, propName = 'value') {
            // Stop the native event from bubbling
            if (e && e.stopPropagation) {
                e.stopPropagation();
            }

            // NOTE: Removed direct prop mutation - props should only be updated by parent
            // The parent component will handle the change event and update its state,
            // which will trigger a re-render and pass new props to this component
            //
            // Old code (caused reactivity issues):
            // if (propName in this.props) {
            //     this.props[propName] = value;
            // }

            // Emit CustomEvent with detail
            this.dispatchEvent(new CustomEvent('change', {
                bubbles: true,
                composed: true,
                detail: { value }
            }));
        }

        /**
         * Resolve after the next effect flush and DOM commit complete.
         * Rendering is globally batched, so this just delegates to the global
         * nextRender() - there is no per-component variant.
         * @returns {Promise<void>}
         */
        nextRender() {
            return nextRender();
        }

        /**
         * Resolve when a matched child exists in this component's subtree, its
         * custom element is defined (covers lazy import()ed definitions), and
         * its first render + mounted() have completed.
         *
         * Resolves null (never rejects) if THIS component unmounts while
         * waiting - callers write `if (!el) return;`, no try/catch.
         *
         * @param {string|Element} selectorOrElement - CSS selector queried within
         *     this subtree, or a specific element to wait on.
         * @returns {Promise<Element|null>}
         */
        async whenMounted(selectorOrElement) {
            const UNMOUNTED = Symbol('unmounted');

            // A promise that resolves when THIS (the waiter) unmounts.
            const unmounted = new Promise(resolve => {
                if (this._isDestroyed) resolve(UNMOUNTED);
                else this._unmountResolvers.push(() => resolve(UNMOUNTED));
            });

            const resolveTarget = () => (typeof selectorOrElement === 'string'
                ? this.querySelector(selectorOrElement)
                : selectorOrElement);

            // One polling lap: at least one render flush AND one macrotask.
            // nextRender() alone resolves through pure microtasks (it forces a
            // flush even when nothing is pending), so a loop awaiting only it
            // spins on the microtask queue and STARVES macrotasks - the very
            // timeout/fetch/import that would produce the awaited child never
            // gets to run.
            const waitLap = () => Promise.all([
                nextRender(),
                new Promise(resolve => setTimeout(resolve, 0))
            ]);

            // Element we already waited one render on without _ready appearing -
            // a defined non-VDX custom element never gets one, so a second lap
            // on the same element returns it as-is instead of spinning forever.
            let waitedForReadyOn = null;

            while (true) {
                if (this._isDestroyed) return null;

                let el = resolveTarget();

                // Selector not matched yet - wait for a render and re-query.
                // (querySelector already scopes to this subtree; an explicitly
                // passed element is trusted and skips this wait.)
                if (!el) {
                    const r = await Promise.race([waitLap(), unmounted]);
                    if (r === UNMOUNTED || this._isDestroyed) return null;
                    continue;
                }

                const tag = el.tagName ? el.tagName.toLowerCase() : '';
                const isCustom = tag.includes('-');

                if (isCustom) {
                    // Ensure the custom element is defined (lazy import()).
                    if (!customElements.get(tag)) {
                        const defined = customElements.whenDefined(tag).then(() => 'defined');
                        const r = await Promise.race([defined, unmounted]);
                        if (r === UNMOUNTED || this._isDestroyed) return null;
                    }

                    // Await the child's first-render-complete promise. If the
                    // element isn't upgraded to a VDX component yet, wait a
                    // render and retry - but only once per element: a defined
                    // custom element with no _ready after a render is not a VDX
                    // component (third-party), and "defined + present" is the
                    // strongest guarantee it can offer.
                    if (el._ready) {
                        const r = await Promise.race([el._ready, unmounted]);
                        if (r === UNMOUNTED || this._isDestroyed) return null;
                        // _ready also resolves at DISCONNECT (never leave a
                        // waiter hanging) - a detached element is not mounted.
                        // Wait a render and retry; reconnect creates a fresh
                        // _ready which the next lap awaits.
                        if (!el.isConnected) {
                            const r2 = await Promise.race([waitLap(), unmounted]);
                            if (r2 === UNMOUNTED || this._isDestroyed) return null;
                            continue;
                        }
                    } else if (waitedForReadyOn !== el) {
                        waitedForReadyOn = el;
                        const r = await Promise.race([waitLap(), unmounted]);
                        if (r === UNMOUNTED || this._isDestroyed) return null;
                        continue;
                    }
                }

                return el;
            }
        }

        /**
         * Create a latest-wins async task bound to this component's lifetime -
         * in-flight runs are auto-cancelled when the component unmounts. The
         * task itself stays usable, so a task created once in a class
         * constructor keeps working after a disconnect->reconnect DOM move
         * (dispose() would kill it permanently; the element may come back).
         * @param {(signal: AbortSignal, ...args: any[]) => any} fn
         * @returns {ReturnType<typeof createTask>}
         */
        createTask(fn) {
            const task = createTask(fn);
            this._boundTasks.push(task);
            return task;
        }

        connectedCallback() {
            // A connect reaction can be delivered after the element has
            // already been removed again - an outer component adopting this
            // one as light DOM detaches it in its own connectedCallback,
            // before this one runs. Rendering in limbo built a ghost subtree
            // that never got mounted()/unmounted(); the real connect follows.
            if (!this.isConnected) return;

            // Allow reconnection of previously disconnected elements
            // Web Components can be disconnected and reconnected multiple times
            if (this._isDestroyed) {
                // Reset destroyed flag to allow reconnection
                this._isDestroyed = false;
            }

            // Claim this connect's generation. Continuations queued below
            // (mount hook, structural re-instantiation, error fallback and
            // recovery, afterRender) capture `gen` and no-op when a newer
            // connect has superseded them - the resettable flags alone cannot
            // catch a synchronous disconnect->reconnect (DOM move).
            const gen = ++this._connectGen;
            const isReconnect = this._childrenCaptured;

            // Parse attributes as props (prototype setters handle property access)
            this._parseAttributes();

            // Mark as mounted BEFORE initial render to prevent double-render
            this._isMounted = true;
            if (this._onConnect) for (const fn of this._onConnect) fn(true);

            // Recreate the first-render-complete promise per connect (the
            // constructor made the first one; disconnect and mount-completion
            // consume it). Without this, whenMounted()'s "first render +
            // mounted() done" guarantee is void for any element that ever
            // disconnected - its old _ready stays resolved forever.
            if (!this._resolveReady) {
                this._ready = new Promise(resolve => { this._resolveReady = resolve; });
            }

            // Light DOM is captured ONCE, on first connect; on reconnect the
            // element's content is its own previous render.
            if (!isReconnect) {
                captureLightDom(this);
                this._childrenCaptured = true;
            } else if (options.template) {
                // Reconnect: clear the remnants of the previous render (slot
                // effect disposal at disconnect removed slot-created nodes;
                // static nodes remain) so re-instantiation doesn't duplicate
                // them. props.children keeps the first-connect capture.
                this.textContent = '';
            }

            // Note: Store subscriptions are no longer needed because this.stores[name]
            // directly references store.state. Templates access this.stores.name.property
            // which tracks the store's reactive state directly (fine-grained reactivity).

            // Class-authored components: the user constructor runs now, after
            // attributes are parsed and children captured, so constructor(props)
            // sees real values. Once per element; reconnection does not re-run it.
            if (options._class && !this._classConstructed) {
                this._classConstructed = true;
                runClassConstructor(this, options, name);
            }


            // Computeds are per connect (disposed at disconnect)
            if (computedNames.length > 0 && !this._computeds) {
                createComputeds(this, options, computedNames);
            }

            // Fine-grained rendering: one compute effect per connect, slot
            // effects as its children. See component-render.js.
            if (options.template) mountTemplate(this, options, name, gen);

            // Call mounted hook AFTER initial render (async, non-blocking), and
            // after the commit of the flush that connected it (afterCommit), so it
            // sees what that render wrote to elements that already existed. The
            // _ready promise (for whenMounted) resolves here, after mounted() - so a
            // waiter sees a fully-initialized child.
            // Hold nextRender() until this mount hook has run: state
            // written by mounted() belongs to the render an awaiting caller
            // is waiting on (otherwise `await nextRender()` resolves between
            // the child mounting and its mounted() writes rendering).
            holdNextRender();
            // a reconnect inside this render (its template moved the element) queued the live
            // mount job; this one is superseded and must not take `_mountJob` from it
            const live = this._mountJob;
            const job = afterCommit(() => {
                try {
                    // Check if still mounted (might have unmounted during render)
                    // AND still the same connect - a synchronous DOM move queues a
                    // second mount microtask; without the gen check, mounted()
                    // fires once per queued microtask instead of once per connect.
                    if (this._isMounted && this.isConnected && !this._isDestroyed && gen === this._connectGen) {
                        this._mountedHookRan = true;
                        try {
                            if (options.mounted) {
                                options.mounted.call(this);
                            }
                            if (this._resolveReady) {
                                this._resolveReady(this);
                                this._resolveReady = null;
                            }
                        } finally {
                            // a throwing hook still delivers what waited for it
                            replayEarly(this, gen);
                        }
                    }
                } finally {
                    releaseNextRender();
                }
            }, this, () => {
                // retired by a stop that dropped everything: treated as detached from here
                // whenMounted() and nextRender() do not hang. Its early changes are not cleared
                // here: each carries its stop epoch, and replayEarly drops it
                if (gen === this._connectGen && this._isMounted && this.isConnected) this._isMounted = false;
                if (this._resolveReady) { this._resolveReady(this); this._resolveReady = null; }
                releaseNextRender();
            });
            if (gen !== this._connectGen) this._mountJob = live;
        }

        // Present so Element.moveBefore() moves this element atomically: no
        // disconnectedCallback/connectedCallback pair, so no unmounted()/mounted().
        connectedMoveCallback() {}

        disconnectedCallback() {
            // Set flags FIRST to prevent any new operations
            this._isDestroyed = true;
            this._isMounted = false;
            this._mountJob = null;   // its queued job still runs, finds the gen gone and releases
            if (this._onConnect) for (const fn of this._onConnect) fn(false);

            // Notify whenMounted() waiters that this element unmounted.
            if (this._unmountResolvers && this._unmountResolvers.length > 0) {
                const resolvers = this._unmountResolvers;
                this._unmountResolvers = [];
                for (const resolve of resolvers) resolve();
            }
            // Never leave a whenMounted() await hanging on an element that
            // unmounted before it finished its first render.
            if (this._resolveReady) {
                this._resolveReady(this);
                this._resolveReady = null;
            }

            // Cancel (not dispose) component-bound tasks: in-flight runs
            // abort, but the tasks stay usable if the element reconnects
            // (a task created in a class constructor exists once per element).
            if (this._boundTasks) {
                for (const task of this._boundTasks) task.cancel();
            }

            // Dispose reactive effects IMMEDIATELY to stop state updates from triggering renders
            // This must happen before calling unmounted() hook
            if (this._cleanups && this._cleanups.length > 0) {
                this._cleanups.forEach(fn => fn());
                this._cleanups = [];
            }

            // Clean up fine-grained rendering effects
            if (this._fineGrainedCleanup) {
                this._fineGrainedCleanup();
                this._fineGrainedCleanup = null;
            }

            // Call unmounted hook (after effects are disposed) - but only when
            // this connect's mounted() actually ran. A synchronous disconnect
            // can arrive before the queued mount microtask; delivering
            // unmounted() for a mount that never happened breaks pairing.
            if (options.unmounted && this._mountedHookRan) {
                options.unmounted.call(this);
            }
            this._mountedHookRan = false;

            // Dispose computed properties (recreated if the element reconnects)
            if (this._computeds) {
                for (const c of Object.values(this._computeds)) {
                    if (c && c.dispose) c.dispose();
                }
                this._computeds = null;
            }

            // Clear refs to prevent memory leaks from stale DOM references
            this.refs = {};
        }

        attributeChangedCallback(name, oldValue, newValue) {
            if (oldValue === newValue || this._suppressAttributeChange || !this.props) {
                return;
            }

            // Before the FIRST connect, initial attributes are applied by
            // _parseAttributes (which implements kebab-over-legacy precedence
            // when both attribute forms are present) - skip them here.
            if (this._connectGen === 0) {
                return;
            }

            // `name` arrives lowercase; map kebab/lowercase forms to the prop.
            // The value came FROM the attribute, so it is not mirrored back.
            // While detached, propsChanged is not called.
            const propName = attrToProp.get(name);
            if (propName) {
                const change = spec.commitProp(this, propName, newValue, true);
                if (change) spec.deliver(this, [change]);
            }
        }

        static get observedAttributes() {
            // Observe kebab-case and legacy lowercase forms of all props
            return spec.observedAttributes;
        }

        _parseAttributes() {
            parseAttributes(this, options, spec);
        }

        /** The renderer's commit brackets one component's queued writes. */
        _beginPropBatch() {
            if (this._propBatch) return false;
            this._propBatch = [];
            return true;
        }

        _endPropBatch(epoch) {
            const changes = this._propBatch;
            const settle = this._propBatchSettle;
            this._propBatch = null;
            this._propBatchSettle = false;
            if (changes.length) spec.notifyProps(this, changes, true, epoch);
            else if (settle) spec.settleProps(this);
        }

        /**
         * Inject component styles into document head (shared by both render paths)
         */
        _injectStyles() {
            injectStyles(this, options);
        }

        /**
         * Public render method - no-op in fine-grained mode.
         * Kept for API backwards compatibility.
         */
        render() {
            // No-op - fine-grained effects handle all updates automatically
        }

        // Helper method to access methods from component
        // The renderer asks what a value would store (undefined -> the default), to leave a mirror
        // that already shows it in place; undefined for a name that is not a declared prop
        _resolveProp(propName, value) {
            return spec.isDeclared(propName) ? { value: spec.resolveIncoming(propName, value) } : undefined;
        }

        $method(name) {
            return options.methods?.[name]?.bind(this);
        }
    }

    // Define property accessors on prototype BEFORE registration

    // A declared prop's accessor: one commit and one notify, the same two calls
    // setProps and attributeChangedCallback make. The accessor exists only on an
    // upgraded element, whose constructor has already created this.props; what a
    // template hands an element before its class registers goes through
    // pending-props.js.
    const createPropSetter = (propName) => ({
        get() {
            return this.props ? this.props[propName] : undefined;
        },
        set(value) {
            value = spec.resolveIncoming(propName, value);
            if (debugPropSetHook) {
                debugPropSetHook(this.tagName || name, propName, value, this._isMounted);
            }
            const change = spec.commitProp(this, propName, value);
            if (change) spec.deliver(this, [change]);
        },
        enumerable: true,
        configurable: true
    });

    // children / slots, and the _vdx* names the renderer sets them through
    // (a template's own `children` property would collide with the DOM's).
    // Four accessors, one shape: the value lands on props and settles as a declared
    // prop does, without propsChanged (1.2 never called it for content).
    const contentAccessor = (accessor, key) => ({
        get() {
            return this.props ? this.props[key] : undefined;
        },
        set(value) {
            if (debugPropSetHook) {
                debugPropSetHook(this.tagName || name, accessor, value, this._isMounted);
            }
            this.props[key] = value;
            if (this._propBatch) this._propBatchSettle = true;   // at _endPropBatch
            else spec.settleProps(this);
        },
        enumerable: true,
        configurable: true
    });
    for (const [accessor, key] of [['children', 'children'], ['slots', 'slots'],
                                   ['_vdxChildren', 'children'], ['_vdxSlots', 'slots']]) {
        Object.defineProperty(Component.prototype, accessor, contentAccessor(accessor, key));
    }


    // Batched prop assignment: updates ALL backing values before firing any
    // propsChanged callback, so a handler can safely read this.props for
    // sibling props delivered in the same batch. The router uses this for
    // params+query — with individual setters, the params handler runs while
    // this.props.query is still stale (and vice versa).
    Object.defineProperty(Component.prototype, 'setProps', {
        value: function setProps(newProps) {
            if (!newProps || typeof newProps !== 'object') return;


            const changes = [];
            for (const [propName, rawValue] of Object.entries(newProps)) {
                // Only declared props with generated accessors participate in
                // batching; special/undeclared props fall back to plain
                // assignment (identical to setting the property directly)
                if (!spec.isDeclared(propName)) {
                    this[propName] = rawValue;   // the setter applies the rule
                    continue;
                }
                const value = spec.resolveIncoming(propName, rawValue);
                if (debugPropSetHook) {
                    debugPropSetHook(this.tagName || name, propName, value, this._isMounted);
                }
                const change = spec.commitProp(this, propName, value);
                if (change) changes.push(change);
            }
            // All backing values are current - now notify, once for the batch
            spec.deliver(this, changes);
        },
        writable: true,
        configurable: true
    });

    // Define accessors for all declared props
    if (options.props) {
        for (const propName of Object.keys(options.props)) {
            if (reservedNames.has(propName) || propName === 'children' || propName === 'slots') {
                if (reservedNames.has(propName)) {
                    console.warn(`[VDX Security] Skipping reserved prop name: ${propName}`);
                }
                continue;
            }
            if (propName === 'style') {
                console.warn(`[VDX] <${name}>: a "style" prop is never delivered - style="" lands on the host element. Use another name (cl-dialog: dialog-style).`);
                continue;
            }
            Object.defineProperty(Component.prototype, propName, createPropSetter(propName));
        }
    }

    // Define accessors for computed properties - read as plain properties
    // (this.total, not this.total()). get() registers the reading effect as
    // a dependent, so templates re-render when the computed invalidates.
    for (const cname of computedNames) {
        Object.defineProperty(Component.prototype, cname, {
            get() {
                const c = this._computeds && this._computeds[cname];
                if (c) return c.get();
                // Detached after a connect: no cached computed (they are per connect,
                // so nothing holds a removed element), so run the getter itself.
                // Until the first connect's computeds exist - the
                // constructor and class field initialisers included - it reads
                // undefined, as on 1.2
                return this._gettersRun ? options.computed[cname].call(this) : undefined;
            },
            enumerable: true,
            configurable: true
        });
    }

    // Register the custom element. On a name collision, keep the existing
    // definition and warn loudly - silently registering nothing (and
    // returning a class that isn't the one in the registry) hides the
    // conflict until components render as the wrong thing.
    const existing = customElements.get(name);
    if (existing) {
        const registered = componentDefinitions.get(name) || existing;
        // Re-registering the SAME definition (same class or options object,
        // e.g. a defineComponent call that runs twice) is idempotent and
        // silent; a different definition under the same name is a collision
        if (registered._vdxSource !== source) {
            console.warn(
                `[defineComponent] <${name}> is already defined; kept the first - use another tag name`
            );
        }
        return registered;
    }
    // props and getters are prototype members; methods (both formats) are bound per instance
    if ('then' in Component.prototype || (options.methods && 'then' in options.methods)) {
        warnThenable(name);
        // Class path only: there `options` is the framework's own object; in the options format
        // it is the user's, which may be frozen. The options format never reaches the instance check.
        if (options._class) options._thenChecked = true;
    }
    Component._vdxSource = source;
    customElements.define(name, Component);
    componentDefinitions.set(name, Component);

    return Component;
}
