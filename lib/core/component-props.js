/**
 * How a declared prop's value gets INTO a component - the prototype setter,
 * setProps, attributeChangedCallback, the pre-construction pending values and
 * the attribute parse at connect all come through here. The rules, once, as
 * a per-definition spec:
 *
 *   resolveIncoming  what `undefined` means (not provided -> the default)
 *   writeProp        the store, uncommitted (the first parse)
 *   mirrorAttribute  how a value shows up as an attribute (strings only)
 *   commitProp       the ONE write to props, mirrored, reporting the change
 *   notifyProps      ONE version bump per batch, then linked() fields settle,
 *                    then propsChanged, per change
 *   parseAttributes  the first-connect read: pending template values, direct
 *                    properties, attributes, json-*, then defaults
 *
 * A spec is closed over the definition's `options` so the callers stay one
 * line each. No DOM reads beyond the element itself, no rendering.
 */

import { kebabToCamel } from './constants.js';
import { takePendingProps } from './pending-props.js';
import { scheduleRender } from './component-render.js';
import { hostAppliedRule } from './host-attrs.js';
import { reportUpdateError, throwLater, trigger } from './reactivity.js';
import { getStopEpoch } from './loop-breaker.js';
import { deferDelivery, nextWriteSeq } from './template-renderer.js';


/**
 * A prop change is admitted and delivered only to a live element. `_isMounted` lags a detach that
 * is still running its disconnect callbacks (an ancestor's); the connection does not
 * (tests/framework/live-element.test.js)
 */
export const isLive = (el) => el._isMounted && el.isConnected;


/**
 * `===`, except a re-delivered NaN is not a change. Not Object.is:
 * 0 -> -0 stays no change, as on 1.2.
 */
export const sameRaw = (a, b) => a === b || (a !== a && b !== b);


/**
 * A declared prop that writes deliver: children/slots/style never go through a
 * write (and reserved names cannot be props), so a declaration about
 * them would be accepted and never apply.
 */
export const isDeliverableProp = (options, propName) => Boolean(options.props) &&
    Object.prototype.hasOwnProperty.call(options.props, propName) &&
    !RESERVED_PROP_NAMES.has(propName) &&
    propName !== 'style' && propName !== 'children' && propName !== 'slots';

/** Property names no prop may shadow. */
export const RESERVED_PROP_NAMES = new Set([
    'constructor', '__proto__', 'prototype', 'toString',
    'valueOf', 'hasOwnProperty', 'isPrototypeOf'
]);

/**
 * Names the framework keeps on a component element or its prototype. A prop or class field with
 * one of them clobbers framework state: warned at define (props) and first construction (fields).
 * Kept matched to the code by tests/node/internal-names.mjs
 */
export const INTERNAL_NAMES = new Set(('_beginPropBatch _boundTasks _childrenCaptured _classConstructed ' +
    '_cleanups _computeEffect _connectGen _early _endPropBatch _fgReinstantiate _fineGrainedCleanup ' +
    '_gettersRun _hasRenderError _injectStyles _isDestroyed _isMounted _mountedHookRan _mountJob ' +
    '_onConnect _onProps _parseAttributes _pchg _propBatch _propBatchSettle _propsVersion _ready ' +
    '_resolveProp _resolveReady _stylesInjected _suppressAttributeChange _unmountResolvers ' +
    '_vdxChildren _vdxSlots __propsProbe').split(' '));

const toKebabCase = (str) => str.replace(/[A-Z]/g, c => '-' + c.toLowerCase());

export function createPropSpec(options, tag = 'component') {
    // Attribute name mapping: camelCase props are exposed as kebab-case
    // attributes (fromUnit <-> from-unit). HTML lowercases attribute names,
    // so a camelCase prop name can never match a literal attribute; the
    // legacy smushed-lowercase form (fromunit) is also accepted for reading.
    const propAttrNames = new Map();  // propName -> canonical (kebab) attribute name
    const attrToProp = new Map();     // observed attribute name -> propName
    if (options.props) {
        for (const propName of Object.keys(options.props)) {
            const kebab = toKebabCase(propName);
            propAttrNames.set(propName, kebab);
            attrToProp.set(kebab, propName);
            const lower = propName.toLowerCase();
            if (!attrToProp.has(lower)) {
                attrToProp.set(lower, propName);
            }
        }
    }

    // `undefined` means "not provided", not "the value undefined". The first
    // render already resolves it to the declared default (parseAttributes), so
    // every later write must agree - otherwise the meaning of a prop depends on
    // whether a render is the first one, and `${maybeMissing}` silently blows
    // past the default the second time it evaluates. `null` stays an explicit
    // null.
    const resolveIncoming = (propName, value) =>
        value === undefined ? options.props[propName] : value;

    /** Store, uncommitted (the first parse). */
    const writeProp = (el, propName, value) => { el.props[propName] = value; };

    // The attribute is a MIRROR of a prop, for devtools and CSS: a string is
    // written through, anything else has no attribute form and clears a stale
    // one - including the text mirror the renderer writes while the element
    // is still unregistered (applyAttributeDirect's unowned-name path).
    //
    // A host-applied name (`hidden`, `spellcheck`, `class`...) has no mirror:
    // its attribute is the host's, and the one rule that writes it
    // (host-attrs.js) is applied here too, so `el.hidden = true` on a class
    // that declares `hidden` hides the element exactly as the template would.
    const mirrorAttribute = (el, propName, value) => {
        const attrName = propAttrNames.get(propName) || propName;
        el._suppressAttributeChange = true;
        const host = hostAppliedRule(el, attrName);
        if (host) {
            host(el, attrName, value);
        } else if (typeof value === 'string') {
            el.setAttribute(attrName, value);
        } else if (el.hasAttribute(attrName)) {
            el.removeAttribute(attrName);
        }
        // A stale legacy smushed-lowercase attribute (e.g. from static HTML
        // written before kebab-case support)
        if (attrName !== propName.toLowerCase() && el.hasAttribute(propName)) {
            el.removeAttribute(propName);
        }
        el._suppressAttributeChange = false;
    };

    /**
     * Write one prop. Returns `[propName, value, oldValue]` when the value
     * changed, null when it did not (identity for objects, by design: a deep
     * comparison is too expensive). A value that arrived FROM the attribute
     * is not mirrored back into it.
     */

    const commitProp = (el, propName, value, fromAttribute = false) => {
        const oldValue = el.props[propName];
        if (sameRaw(value, oldValue)) return null;
        // the write that last changed it: a replayed delivery is stale once this moves past it
        (el._pchg || (el._pchg = Object.create(null)))[propName] = nextWriteSeq();
        el.props[propName] = value;
        if (!fromAttribute) mirrorAttribute(el, propName, value);
        return [propName, value, oldValue];
    };

    /**
     * Tell the component. ONE version bump for the batch, then propsChanged
     * once per change, in order, after every backing value is current - so a
     * handler reading a sibling prop, or a getter over it, sees the batch.
     * propsChanged only while live: before the first connect the constructor reads
     * props, and a change made while not live (detached, or inside an ancestor's
     * disconnect) is not delivered at reconnect. The version bump is
     * not gated.
     */
    const notifyProps = (el, changes, inCommit = false, epoch = getStopEpoch()) => {
        if (changes.length === 0) return;
        settleProps(el);
        // propsChanged is not called while detached, nor at reconnect:
        // cl-dialog and cl-sidebar lock page scroll from it. The prop's queued
        // early calls go too: replayEarly's skip sees only a write after the last of them
        if (!isLive(el)) {
            if (el._early) {
                const q = el._early.filter(e => !changes.some(c => c[0] === e[0]));
                el._early = q.length ? q : null;
            }
            return;
        }
        // a batch from before a loop stop is dropped, deferred or not
        if (epoch !== getStopEpoch()) return;
        // mounted() runs before anything is delivered
        if (el._mountJob) { deferDelivery(el, changes); return; }
        if (typeof el.propsChanged === 'function') {
            const gen = el._connectGen;
            // Every handler runs; then the first error goes to the caller (a direct
            // set, setProps) and later ones to a timer, never to an enclosing
            // flushSync. A commit has no caller: its errors are reported.
            let failed = false, first;
            for (const [propName, value, oldValue] of changes) {
                // A handler that disconnected the element ends the batch
                if (!isLive(el)) break;
                // ... or reconnected it (a fallback keyed move): the rest belongs to the old
                // connection; the new one reads them as its starting props (a reconnect, or a
                // keyed move on the remount path)
                if (el._connectGen !== gen) break;
                // ... or a loop stop since the batch began: nothing more is delivered
                if (epoch !== getStopEpoch()) break;
                // A call whose prop changed since it was queued (the handler of an
                // earlier one wrote it) is stale: skip it, so newValue always equals the prop
                if (!sameRaw(el.props[propName], value)) continue;
                try {
                    el.propsChanged(propName, value, oldValue);
                } catch (e) {
                    if (inCommit) reportUpdateError(e);
                    else if (failed) throwLater(e);
                    else { failed = true; first = e; }
                }
            }
            if (failed) throw first;
        }
    };

    /** Every way a prop arrives (setter, attribute, setProps, JSON hydration) ends
     *  here: inside the renderer's batch the change waits for its end, otherwise
     *  the component is told now. */
    const deliver = (el, changes) => {
        if (el._propBatch) el._propBatch.push(...changes);
        else notifyProps(el, changes);
    };

    /** notifyProps without propsChanged: also the tail of a children/slots write */
    const settleProps = (el) => {
        // Bump first: a cached getter read inside either hook is current. Detached
        // too: a reactive read of a prop-derived value sees the change
        if (el._propsVersion) {
            // A plain cell: the bump reads v untracked, so an effect that writes a prop
            // does not subscribe to its own bump (and loop, or re-run a parent's render
            // that delivered a child's first props over the child's next write)
            el._propsVersion.v++;
            trigger(el._propsVersion, 'v');
            // Error fallbacks have no reactive effects watching _propsVersion
            if (el._isMounted && el._hasRenderError) scheduleRender(el);
        }
        // linked() fields settle after the batch is stored, connected or not:
        // a change nothing reads still ends the user's value
        if (el._onProps) for (const fn of el._onProps) fn();
    };

    const isDeclared = (propName) => isDeliverableProp(options, propName);

    return {
        propAttrNames, attrToProp, resolveIncoming, mirrorAttribute,
        writeProp, commitProp, notifyProps, deliver, settleProps, isDeclared,
        observedAttributes: [...attrToProp.keys()]
    };
}

/**
 * The first-connect read of every declared prop, in precedence order.
 *
 * Values a template handed this element before its class was registered come
 * first: they are the only source that still has the ${} value's TYPE - the
 * attribute and the inherited DOM property have both already coerced it to a
 * string (see pending-props.js). Then a property set directly on the element
 * before connect, then the attribute (kebab form, then the legacy lowercase
 * form), then the declared default.
 */
export function parseAttributes(el, options, spec) {
    const pending = takePendingProps(el);

    if (options.props) {
        for (const propName of Object.keys(options.props)) {
            if (propName === 'style') {
                // never delivered: style="" is the host element's attribute
                continue;
            }

            if (pending && pending.has(propName)) {
                // Recorded under the prop's own name: the renderer resolves the
                // kebab attribute form before it decides ownership, so both
                // sides agree on what the class owns. Mirrored like any other
                // delivery, so tabindex="${0}" on a class that OWNS tabindex
                // ends up as it would have had the class been registered at
                // render. Silent: the first render reads props fresh.
                spec.commitProp(el, propName, pending.get(propName));
                continue;
            }

            // A value committed before this connect - a template's eager
            // delivery, or el[propName] = value before insertion - wins over
            // the attribute, even when it equals the declared default: the
            // attribute may be the host rule's own writing (spellcheck="false"
            // for a boolean false), which is not the value.
            if (Object.prototype.hasOwnProperty.call(el.props, propName)) {
                continue;
            }

            // Check if property was set directly on element (before connectedCallback)
            // This happens when el[propName] = value is set before adding to DOM
            if (propName in el && el[propName] !== undefined && el[propName] !== options.props[propName]) {
                spec.writeProp(el, propName, el[propName]);
                continue;
            }

            // Check for attribute: kebab-case form first, then the legacy
            // smushed-lowercase form (getAttribute lowercases propName, so
            // 'fromUnit' reads the 'fromunit' attribute)
            let attrValue = el.getAttribute(spec.propAttrNames.get(propName));
            if (attrValue === null) {
                attrValue = el.getAttribute(propName);
            }
            if (attrValue !== null) {
                spec.writeProp(el, propName, attrValue);
            } else if (!(propName in el.props)) {
                // Use default from props definition if not already set
                spec.writeProp(el, propName, options.props[propName]);
            }
        }
    }

    // Process json-* attributes for hydration from <script type="application/json"> elements
    // Example: <my-component json-items="items-data"></my-component>
    //          <script type="application/json" id="items-data">[...]</script>
    const jsonAttrsToRemove = [];
    for (const attr of el.attributes) {
        if (attr.name.startsWith('json-')) {
            // Extract prop name by removing 'json-' prefix and converting to camelCase
            const propName = kebabToCamel(attr.name.slice(5));
            const scriptId = attr.value;
            const scriptEl = document.getElementById(scriptId);

            // On any failure the prop keeps its declared default.
            const warn = (why, tip) => console.warn(`[${el.tagName}] json-${propName}: ${why}\n  Tip: ${tip}`);
            // A declared prop is committed - a reconnect's new value reaches the
            // component - but not mirrored: the value came from an attribute, and
            // 1.2 wrote no attribute here. An undeclared name is
            // stored as before.
            const hydrate = (text, onError) => {
                let parsed;
                try {
                    parsed = JSON.parse(text);
                } catch (e) {
                    onError(e);
                    return;
                }
                if (spec.isDeclared(propName)) {
                    const change = spec.commitProp(el, propName, parsed, true);
                    if (change) spec.deliver(el, [change]);
                } else {
                    spec.writeProp(el, propName, parsed);
                }
            };
            if (scriptEl && scriptEl.type === 'application/json') {
                hydrate(scriptEl.textContent, e =>
                    warn(`invalid JSON in #${scriptId} (${e.message})`, `fix the JSON in <script id="${scriptId}">`));
            } else if (!scriptEl) {
                hydrate(scriptId, e =>
                    warn(`no element #${scriptId}, and not inline JSON (${e.message})`,
                        `add <script type="application/json" id="${scriptId}">, or give inline JSON`));
            } else {
                warn(`#${scriptId} has type "${scriptEl.type || '(none)'}"`, 'add type="application/json" to the script tag');
            }

            jsonAttrsToRemove.push(attr.name);
        }
    }

    // Remove json-* attributes after processing (don't modify while iterating)
    for (const attrName of jsonAttrsToRemove) {
        el.removeAttribute(attrName);
    }
}
