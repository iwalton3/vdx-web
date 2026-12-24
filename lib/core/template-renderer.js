/**
 * Fine-Grained Template Renderer
 *
 * Instantiates compiled templates into real DOM nodes with per-binding effects.
 * Each dynamic value creates its own effect that updates only that DOM location.
 *
 * Key concepts:
 * - Templates are compiled once (by template-compiler.js)
 * - This renderer creates DOM nodes and wires up reactive effects
 * - Updates are O(1) per binding (no full-tree diffing)
 */

import { createEffect, withoutTracking, track, trigger, wrapNested, registerEffectFlushHooks, runAsEffect, getActiveEffect, getFrameFlush, reportUpdateError, throwLater, isFlushingEffects, hasPendingEffects } from './reactivity.js';
import { loopBreaker, getRunDepth, atRunDepth, getStopEpoch, isDeferred, LOOP_DEFER } from './loop-breaker.js';
import { isHtml, isRaw, isContain, isMemoEach, resolveWhen, OP, sanitizeUrl, HTML_MARKER, EMPTY_WHEN_RESULT, toKeyedChild, isSameCompiled } from './template.js';
import { componentDefinitions } from './component.js';
import { DANGEROUS_KEYS, SVG_TAG_CASE, SVG_ATTR_CASE, SVG_NS, nullish, isBooleanAttr, isRefusedAttr, isHandlerAttr, refusedAttrMessage, literalAttrValue, kebabToCamel, toKebabCase } from './constants.js';
import { hostAppliedRule, isOwnElementProp, writeBooleanAttr, DANGEROUS_CSS } from './host-attrs.js';
import { writeLiteralAttr, sanitizeUrlAttr } from './literal-attr.js';
import { moveNodeAfter } from './dom-move.js';
import { setStaticBuilder } from './template-compiler.js';
import { recordPendingProp } from './pending-props.js';

// ============================================================================
// Deferred DOM Updates System
// ============================================================================
// Effects run via microtask. The writes they queue are committed on the next
// microtask, drained to quiet there: a delivered prop runs the child's render and
// its writes commit in the same drain, every level deep. The
// commit owns its scheduled flag while the drain runs, so a drain does not request
// a commit per pass. Timing and the loop cap: docs/reactivity.md, "What flushSync
// guarantees". Deferring defers the writes; it saves no layout.

/** Pending attribute updates: Map<Element, Map<attrName, value>> */
const pendingAttrUpdates = new Map();

/** Commit passes being applied, innermost last. A write leaves its pass as it is
 *  applied; a newer write queued for an element takes that element's waiting writes
 *  with it (applyAttribute), so no earlier value is applied after a later one. */
const commitPasses = [];



/**
 * Form controls whose live `value` this renderer actually set, so a later
 * nullish binding knows whether there is anything of ours to clear.
 */
const appliedFormValues = new WeakMap();

/**
 * Rule 1: a text-like field's bound `value` is written only when the bound value
 * changed since the binding last ran, so an unrelated re-render never overwrites
 * what the user is typing (the typing race). Decided when the binding runs, not at
 * the deferred commit, which can miss 'abc' then '' in one batch. Keyed per element,
 * so a row re-render that rebuilds the effect is not a change. `checked=` keeps
 * write-on-re-run: rule 1 there breaks working refusals (docs/templates.md,
 * "Refusing or delaying a toggle").
 * A bound <select> has its own rule (below).
 * So does type=range: the browser clamps it to min/max with no input event, and
 * only a re-write heals it once max is raised.
 */
const boundTextValues = new WeakMap();
function isRule1Field(el) {
    return el.tagName === 'TEXTAREA' ||
        (el.tagName === 'INPUT' && el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'range');
}
/**
 * A bound <select> writes as 1.2 did:
 * a value is assigned - its option, a value="" one included, else blank; a
 * nullish value (null/undefined/false) clears to '' only if this binding applied
 * a value before, so at mount it leaves the browser default.
 * On top of 1.2: the bound
 * value is re-applied whenever the option list or an option's value changes -
 * options that load late, or reload - and no match shows blank. Not '':
 * 1.2 never applied a '' that arrived before its options, and the
 * first option showed. Every re-render re-applies the bound value, as on 1.2,
 * so a pick the page never writes back is overwritten at the next one.
 */
const boundSelectValues = new WeakMap();   // el -> { value }
const reappliedSelectValue = (v) => !nullish(v) && v !== '';
function applySelectValue(el, value) {
    let b = boundSelectValues.get(el);
    if (!b) {
        b = { value };
        boundSelectValues.set(el, b);
        if (typeof MutationObserver !== 'undefined') {
            new MutationObserver(() => {
                if (reappliedSelectValue(b.value) && el.value !== String(b.value)) {
                    el.value = b.value;
                }
            // An unkeyed refill patches option value attributes in place
            }).observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['value'] });
        }
    }
    b.value = value;
    if (nullish(value)) {
        el.removeAttribute('value');
        if (appliedFormValues.get(el)) {
            if (el.value !== '') el.value = '';
            appliedFormValues.delete(el);
        }
        return;
    }
    if (el.value !== String(value)) el.value = value;
    appliedFormValues.set(el, true);
}
function textBindingChanged(el, value) {
    if (boundTextValues.has(el) && Object.is(boundTextValues.get(el), value)) return false;
    boundTextValues.set(el, value);
    return true;
}

/** Whether we're currently in effect flush mode (queue updates vs apply directly) */
let isDeferringUpdates = false;

/** Whether the commit is scheduled */
let domCommitScheduled = false;

// x-model's mark: what an x-model'd field last sent up, by element, until the commit
// delivers the page's value for it. A write the commit holds back for one pass sits in `nextPass`
// (element -> write) until the outermost pass ends; a value committed to the element meanwhile (a
// flushSync() in a handler of the sent value) is newer and cancels it.
let sentUp = new WeakMap();
const nextPass = new Map();

/**
 * Actually apply all pending DOM updates.
 * Called from the commit or flushDOMUpdates (for flushSync).
 */
function applyPendingDOMUpdates() {
    // Commit attribute updates. A write whose binding was disposed between
    // queueing and commit is dropped: its element may already be detached, and
    // for a custom element the property setter is arbitrary component code that
    // must not run against a torn-down binding.
    // Each pass takes the whole queue and clears it, so a flushSync() from a
    // propsChanged below commits only what was queued since, not the rest of this
    // pass - nesting per sibling overflowed the stack. An element
    // that flushSync re-wrote is committed there whole, newest values (its waiting
    // writes moved with the new one); an element it did not touch stays here and
    // is committed after the handler returns. A throwing write is reported
    // (reportUpdateError: to the flushSync that asked, else window.onerror) and
    // every other write still commits.
    while (pendingAttrUpdates.size > 0) {
        const pass = new Map(pendingAttrUpdates);
        pendingAttrUpdates.clear();
        commitPasses.push(pass);
        try {
            // A write to a component whose mounted() is pending applies like any other: stored
            // now, its propsChanged replayed after the hook (component-props.js deferDelivery).
            // A stop strips this pass's component writes in place (dropPendingDOMUpdates)
            const epoch = getStopEpoch();
            for (const [el, attrs] of pass) applyElementWrites(el, attrs, epoch);
        } finally {
            commitPasses.pop();
        }
    }
    if (commitPasses.length > 0) return;
    for (const [el, w] of nextPass) {
        let attrs = pendingAttrUpdates.get(el);
        if (!attrs) pendingAttrUpdates.set(el, attrs = new Map());
        if (!attrs.has('value')) attrs.set('value', w);   // a newer write from the field's render wins
    }
    nextPass.clear();
}

function applyElementWrites(el, attrs, epoch) {
                // One render's writes to one component are one batch: each is stored
                // and mirrored as it applies, propsChanged and the linked settle run
                // once after the last, as setProps does
                const batch = attrs.size > 1 && typeof el._beginPropBatch === 'function' && el._beginPropBatch();
                for (const [name, { value, isCustomTag, owner }] of attrs) {
                    attrs.delete(name);
                    if (owner && owner._disposed) continue;
                    // The page rewrote what the field sent in the same handler (strip a digit,
                    // refuse an untick): the prop first becomes what was sent, the field renders,
                    // and the page's value is the next pass's write - in one pass a field that
                    // re-applies only a changed value would see none (6 -> 7 -> 6)
                    if (name === 'value' && sentUp.has(el)) {
                        const sent = sentUp.get(el);
                        sentUp.delete(el);
                        if (!Object.is(sent, value)) {
                            nextPass.set(el, { value, isCustomTag, owner });
                            try { applyAttributeDirect(el, name, sent, isCustomTag); } catch (e) { reportUpdateError(e); }
                            continue;
                        }
                    }
                    if (name === 'value') nextPass.delete(el);
                    try { applyAttributeDirect(el, name, value, isCustomTag); } catch (e) { reportUpdateError(e); }
                }
                if (batch) try { el._endPropBatch(epoch); } catch (e) { reportUpdateError(e); }
}

/** The commit, a microtask after the effect flush: flushSync's until-quiet loop, which
 *  component.js registers in reactivity.js (one loop, one cap). No fallback:
 *  a missing registration throws here instead of committing one level at a time. */
function commitFrame() {
    try {
        getFrameFlush()();
    } finally {
        domCommitScheduled = false;
    }
}
// The settle's continuations: mounted() hooks, afterRender, renderError, re-instantiation, error
// recovery and the whole-template switch. Each keeps a microtask of its own - its place among the
// application's microtasks - and runs from the settle queue in order. Before one runs, the commit
// that is due (writes queued: the render that queued it) is completed, renders included, so it sees
// that render; renders not yet committed belong to later work and wait. flushSync() runs them all.
// A mount job is `el._mountJob` until it runs: nothing is delivered to `el` before it.
// Errors go to a timer, as a microtask's would.
const settleQueue = [];
let settleHead = 0, settleRunning = false, seqCounter = 0, effectFlushes = 0;
/** Order of prop writes (`el._pchg[prop]`: component.js replayEarly) */
export const nextWriteSeq = () => ++seqCounter;
export const SETTLE_ALL = { done: false };
export function afterCommit(fn, el, cancel) {
    // the render pending (or running) now comes first, as its microtask would (job.flush)
    const job = { fn, el, cancel, flush: isFlushingEffects() || hasPendingEffects() ? effectFlushes + 1 : 0,
        depth: getRunDepth() + 1,   // the chain's depth (loop-breaker.js)
        counts: settleHead >= settleQueue.length };   // the first of a block: one pass of the stop's count
    settleQueue.push(job);
    if (el) el._mountJob = job;
    queueMicrotask(() => runUpTo(job));
    return job;
}
const settleJobs = { _loopName: 'the settle queue', _jobs: true };
/** Run one job; false when a deferral holds it (it stays queued, in order, for the resume) */
function runJob(job) {
    const verdict = loopBreaker.trigger(settleJobs, job.depth, job.counts);
    if (verdict === LOOP_DEFER) return false;
    job.done = true;
    const el = job.el;
    if (el && el._mountJob === job) el._mountJob = null;
    if (verdict) {
        if (job.cancel) try { job.cancel(); } catch (e) { throwLater(e); }
        return true;
    }
    // not under whatever effect is running: the hook's effects are its own
    try { atRunDepth(job.depth, () => withoutTracking(job.fn)); } catch (e) { throwLater(e); }
    return true;
}
/** The loop stop retires the queued continuations too, or a hook would restart the loop from
 *  its own microtask: each is cancelled (its holds released) instead of run. */
export function retireSettleQueue() {
    for (let i = settleHead; i < settleQueue.length; i++) {
        const job = settleQueue[i];
        if (job.done) continue;
        job.done = true;
        if (job.el && job.el._mountJob === job) job.el._mountJob = null;
        if (job.cancel) try { job.cancel(); } catch (e) { throwLater(e); }
    }
    settleQueue.length = 0; settleHead = 0;
}
const queueFree = () => !settleRunning && !isFlushingEffects() && commitPasses.length === 0;
/** Run queued continuations in order, through `until` (SETTLE_ALL: all, those queued meanwhile too).
 *  `settling` (flushSync's settle): stop before a job its own microtask would have run later -
 *  after the commit of writes now queued, or after the render that was pending when it was
 *  queued. The settle runs those, then the rest. Returns whether any ran. Not re-entrant. */
function runSettleQueue(until, settling) {
    if (!queueFree()) return false;
    settleRunning = true;
    let ran = false, held = false;
    try {
        while (settleHead < settleQueue.length && !until.done) {
            const job = settleQueue[settleHead];
            if (!job.done && settling && (pendingAttrUpdates.size > 0 ||
                (job.flush > effectFlushes && hasPendingEffects()))) break;
            settleHead++;   // before the job: a stop inside it resets the queue
            if (job.done) continue;
            if (!runJob(job)) { settleHead--; held = true; break; }   // deferred: it stays at the head
            ran = true;
        }
    } finally {
        settleRunning = false;
        if (settleHead >= settleQueue.length) { settleQueue.length = 0; settleHead = 0; }
        // held across tasks: release the jobs already run, with their elements
        else if (held && settleHead > 0) { settleQueue.splice(0, settleHead); settleHead = 0; }
    }
    return ran;
}
/** Is there a continuation this settle (through `until`) still has to run? */
export function settlePending(until) {
    if (!until || !queueFree()) return false;
    return until === SETTLE_ALL ? settleHead < settleQueue.length : !until.done;
}
/** Bring the queue through `job`: its own microtask */
function runUpTo(job) {
    if (job.done || !queueFree() || isDeferred()) return;
    if (pendingAttrUpdates.size > 0) getFrameFlush()(job);
    else runSettleQueue(job, false);
}
/** A change reached `el`, whose hook is pending: stored now, delivered after mounted() as its own
 *  call, in write order (`el._early`, kept across a reconnect: component.js replayEarly). A setter
 *  never runs a hook out of its turn. An entry is
 *  [name, value, old, write seq, stop epoch]: a loop stop drops the calls queued before it. */
export function deferDelivery(el, changes) {
    const q = el._early || (el._early = []);
    const epoch = getStopEpoch();
    for (const [name, value, old] of changes) q.push([name, value, old, el._pchg[name], epoch]);
}
export const settleQueueLength = () => settleQueue.length - settleHead;

/**
 * Enter deferred update mode. Called at start of effect flush.
 */
function beginDeferredUpdates() {
    isDeferringUpdates = true;
}

/**
 * Exit deferred update mode and request the commit (a microtask, so before paint: new rows
 * and their offset land in the same frame).
 */
function commitDeferredUpdates() {
    isDeferringUpdates = false;
    effectFlushes++;
    requestFrameCommit();
}

/** Request the commit for pending writes or continuations, once, on a microtask. */
function requestFrameCommit() {
    if (pendingAttrUpdates.size > 0 && !domCommitScheduled) {
        domCommitScheduled = true;
        queueMicrotask(commitFrame);
    }
}

/** Writes, or continuations this settle (through `until`) still has to run */
export function hasPendingDOMUpdates(until) {
    return pendingAttrUpdates.size > 0 || settlePending(until);
}
// An element's queued writes are all to a component or all to a native element
const toComponent = (attrs) => { for (const w of attrs.values()) return w.isCustomTag; return false; };
/** The loop stop (component.js): drop queued writes to every component - in the queue and in every
 *  running pass, or a later write to the element would carry them into a new pass - and every
 *  x-model mark and held one-pass write - a mark whose write was not queued would replay the
 *  loop's last sent value at the next commit. Writes to native elements stay. A pass's map is
 *  cleared in place: the loops iterating it see nothing more */
export function dropPendingDOMUpdates() {
    for (const [el, attrs] of pendingAttrUpdates) if (toComponent(attrs)) pendingAttrUpdates.delete(el);
    for (const pass of commitPasses) {
        for (const [el, attrs] of pass) if (toComponent(attrs)) { attrs.clear(); pass.delete(el); }
    }
    sentUp = new WeakMap();
    nextPass.clear();
}

/** flushSync's settle, before it runs the pending effect flush: the continuations whose microtasks
 *  came first run first, as they would have */
export const settleAhead = (until) => pendingAttrUpdates.size === 0 && runSettleQueue(until, true);

/**
 * Force-flush all pending DOM updates immediately.
 * Used by flushSync() when synchronous DOM access is needed.
 */
export function flushDOMUpdates(until) {
    if (pendingAttrUpdates.size > 0) {
        applyPendingDOMUpdates();
    }
    // continuations through `until`, once the settle is quiet: the commit's writes all in
    // (x-model's second step included) and the renders they caused run. Returns whether
    // any ran.
    return !!until && pendingAttrUpdates.size === 0 && !hasPendingEffects() && runSettleQueue(until, true);
}

/**
 * Queue or apply an attribute update depending on mode.
 */
function applyAttribute(el, name, value, isCustomTag) {
    // A <select>'s value applies at once, ahead of the options the same render inserts:
    // queued, a re-applied '' or null lands after late options arrive and blanks the
    // select where 1.2 shows the first option
    const isSelectValue = name === 'value' && el.tagName === 'SELECT';

    if (isDeferringUpdates && !isSelectValue) {
        // Queue for later commit (last-write-wins). An element with writes still
        // waiting in a running pass brings them along, older first, and leaves that
        // pass: the commit that applies this write applies the element whole.
        let attrs = pendingAttrUpdates.get(el);
        if (!attrs) {
            attrs = new Map();
            for (let i = commitPasses.length - 1; i >= 0; i--) {
                const waiting = commitPasses[i].get(el);
                if (waiting) {
                    for (const [n, w] of waiting) attrs.set(n, w);
                    waiting.clear();
                    break;
                }
            }
            pendingAttrUpdates.set(el, attrs);
        }
        attrs.set(name, { value, isCustomTag, owner: getActiveEffect() });
    } else {
        // Apply directly (initial render, outside effect flush, or input values)
        applyAttributeDirect(el, name, value, isCustomTag);
    }
}


// ============================================================================

// Marker for deferred children (passed to custom elements)
const DEFERRED_CHILDREN = Symbol('vdx:deferred-children');

// Marker for value getter functions (to distinguish from actual function values)
export const VALUE_GETTER = Symbol('vdx:value-getter');

// SECURITY: attribute/property names that parse HTML or run script if assigned
/**
 * Parse raw() HTML into a DocumentFragment via a <template> element.
 * Template content has no parsing-context restrictions, so fragments like
 * <tr>/<td>/<li> parse correctly (div/span.innerHTML would drop them),
 * and no wrapper element is introduced around the content.
 * A <script> in it is inert, except inside an <svg>: fixSvgNamespace recreates the
 * element, and it runs. raw() is trusted, so nothing is stripped.
 */
function parseRawHTML(rawValue, inSvg = false) {
    const tpl = document.createElement('template');
    tpl.innerHTML = rawValue.toString();
    // <template>.innerHTML parses in the HTML namespace, so raw SVG markup
    // (<circle>, <path>, …) comes out as HTMLUnknownElements that never paint.
    // Re-namespace the fragment when it's being inserted inside an <svg>.
    if (inSvg) {
        return fixSvgNamespace(tpl.content);
    }
    return tpl.content;
}

/**
 * Insert content into DOM without current effect context.
 * This prevents child component state from becoming dependencies of parent effects,
 * while still allowing child components to establish their own effect tracking.
 * Critical for custom elements whose connectedCallback creates its own reactive effects.
 */
function insertWithoutParentTracking(referenceNode, content) {
    withoutTracking(() => {
        referenceNode.after(content);
    });
}

/**
 * Create a deferred child descriptor.
 * Captures everything needed to instantiate the child later,
 * including the parent component reference for reactive context.
 */
export function createDeferredChild(compiled, values, parentComponent) {
    return {
        [DEFERRED_CHILDREN]: true,
        compiled,
        values,
        parentComponent,
        slotName: null
    };
}

/**
 * Check if a value is a deferred child descriptor
 */
export function isDeferredChild(value) {
    return value && typeof value === 'object' && value[DEFERRED_CHILDREN] === true;
}

/**
 * Wrap raw values in VALUE_GETTER getters reading from a reactive container
 * ({ current: values }), so child effects re-run when the container is
 * updated in place. Single implementation for the five call sites that
 * previously copy-pasted this block.
 * @param {Array} rawValues
 * @param {{current: Array}} valuesRef - reactive container
 * @returns {Array<Function>}
 */
function valuesCell(values) {
    return { current: values };
}

/** Replace a cell's values and wake the bindings reading it */
function setCellValues(cell, values) {
    cell.current = values;
    trigger(cell, 'current');
}

function wrapReactiveValues(rawValues, valuesRef) {
    return rawValues.map((_, index) => {
        const getter = () => { track(valuesRef, 'current'); return wrapNested(valuesRef.current[index]); };
        getter[VALUE_GETTER] = true;
        return getter;
    });
}

/**
 * Instantiate a compiled template into real DOM nodes with reactive effects.
 *
 * @param {Object} compiled - Compiled template (from compileTemplate)
 * @param {Array} values - Dynamic values array
 * @param {Object} component - Component instance for bindings
 * @param {boolean} [inSvg=false] - Whether we're inside an SVG context (for namespace inheritance)
 * @returns {{ fragment: DocumentFragment, effects: Array, cleanup: Function }}
 */
export function instantiateTemplate(compiled, values, component, inSvg = false) {
    const effects = [];
    const fragment = document.createDocumentFragment();

    const cleanup = () => {
        for (const effect of effects) {
            if (effect.dispose) effect.dispose();
        }
        effects.length = 0;
    };

    try {
        instantiateNode(compiled, values, component, fragment, effects, inSvg);
    } catch (e) {
        cleanup();      // nobody else holds what was built before the throw
        throw e;
    }
    return { fragment, effects, cleanup };
}

/**
 * Whether a compiled item root can change node count after instantiation, i.e.
 * whether it puts a slot directly in the list (rather than inside an element,
 * where the slot's content moves with its parent). Only fragment children are
 * walked - everything under an ELEMENT is that element's problem.
 *
 * @param {Object} compiled - Compiled node (a keyed list child)
 * @returns {boolean}
 */
function hasVariableRoot(compiled) {
    if (!compiled) return false;
    if (compiled.op === OP.SLOT) return true;
    if (compiled.op === OP.FRAGMENT) {
        for (const child of compiled.children || []) {
            if (hasVariableRoot(child)) return true;
        }
    }
    return false;
}

/**
 * A keyed child that renders nothing by design: EMPTY_WHEN_RESULT's compiled
 * node (op STATIC with no template). A real static template always carries one.
 */
function isEmptyChild(compiled) {
    return compiled.op === OP.STATIC && compiled.template == null;
}

/**
 * Collect the live nodes of a DOM range, first..tail inclusive.
 */
function walkRange(first, tail) {
    const nodes = [];
    for (let n = first; n; n = n.nextSibling) {
        nodes.push(n);
        if (n === tail) break;
    }
    return nodes;
}

/**
 * Build the per-item record a keyed list keeps (nodes + effects + provenance).
 *
 * Items with a slot at their root can change node count at any time: the slot
 * swaps its own content inside its own effect and the list is never told. A
 * node array captured at instantiation then strands live nodes and re-inserts
 * detached ones on the next move, and misplaces insertPoint. Those items get a
 * trailing comment anchor and report their nodes by walking the DOM instead.
 * Fixed-shape items - the common `item => html`<li>...</li>` - keep the plain
 * array and pay nothing. See BUG-REPORT-keyed-item-node-snapshot.md.
 *
 * Call before inserting the fragment: the anchor is appended to it here.
 *
 * @param {DocumentFragment} fragment - Freshly instantiated item DOM
 * @param {Object} compiled - The item's keyed compiled child
 * @param {Array} effects - Effects owned by the item
 * @param {Object} valuesRef - Reactive values container for the item
 * @returns {Object} Item record with a (possibly live) `nodes`
 */
function makeItemRecord(fragment, compiled, effects, valuesRef) {
    const record = { effects, compiled, valuesRef };
    const snapshot = [...fragment.childNodes];

    if (snapshot.length === 0 || !hasVariableRoot(compiled)) {
        record.nodes = snapshot;
        return record;
    }

    const first = snapshot[0];
    const tail = document.createComment('');
    fragment.appendChild(tail);
    // A getter, not an array - the range is only correct at the moment it is
    // read. Callers must reuse this record object rather than copying it:
    // `{...record}` or `{nodes: record.nodes, ...}` flattens it back into the
    // snapshot this exists to replace.
    Object.defineProperty(record, 'nodes', {
        get: () => walkRange(first, tail),
        enumerable: true,
        configurable: true
    });
    return record;
}

/** Instantiate one keyed child with its reactive values container; insert `fragment`, then read `record.nodes`. */
function createItem(child, component, slotInSvg) {
    const rawValues = child._itemValues || [];
    const valuesRef = valuesCell(rawValues);
    const { fragment, effects } = instantiateTemplate(child, wrapReactiveValues(rawValues, valuesRef), component, slotInSvg);
    return { fragment, record: makeItemRecord(fragment, child, effects, valuesRef) };
}

/** Dispose an item. The range is read first: disposal can detach the node a live walk starts from. */
function removeItem(item) {
    const nodes = item.nodes;
    for (const eff of item.effects) if (eff.dispose) eff.dispose();
    for (const node of nodes) node.remove();
}

/**
 * Update a keyed list (from each()) by diffing items and only updating changed ones.
 * This preserves DOM nodes for unchanged items, avoiding puppeteer element handle issues.
 *
 * @param {Array} newChildren - New compiled children
 * @param {Array} oldChildren - Old compiled children
 * @param {Map} oldItemMap - Map of old items by key
 * @param {Comment} placeholder - Placeholder comment node
 * @param {Object} component - Parent component
 * @param {boolean} slotInSvg - Whether slot is in SVG context
 * @param {boolean} hasExplicitKeys - Whether keys are user-provided (not index-based)
 * @returns {Object|null} { nodes, effects, itemMap } or null if update failed
 */
function updateKeyedList(newChildren, oldChildren, oldItemMap, placeholder, component, slotInSvg = false, hasExplicitKeys = false, onReorder = null) {
    // Build map of old items by key
    const newItemMap = new Map();
    const allNodes = [];
    const allEffects = [];

    // Get keys from children
    const newKeys = newChildren.map(c => c?.key);
    const oldKeys = oldChildren.map(c => c?.key);

    // Check for duplicate keys (which would cause reconciliation bugs).
    // Opt-in diagnostic (window.__LIST_KEY_DEBUG__ = true): building the Sets
    // is O(n) on every keyed update, too costly to run unconditionally on
    // large lists. Enable it in dev/e2e runs - see docs/testing.md.
    if (typeof window !== 'undefined' && window.__LIST_KEY_DEBUG__) {
        const uniqueNewKeys = new Set(newKeys);
        const uniqueOldKeys = new Set(oldKeys);
        if (uniqueNewKeys.size !== newKeys.length) {
            console.warn('[Fine-grained] DUPLICATE KEYS in newChildren!', newKeys.length, 'items but only', uniqueNewKeys.size, 'unique keys. First few keys:', newKeys.slice(0, 5));
        }
        if (uniqueOldKeys.size !== oldKeys.length) {
            console.warn('[Fine-grained] DUPLICATE KEYS in oldChildren!', oldKeys.length, 'items but only', uniqueOldKeys.size, 'unique keys. First few keys:', oldKeys.slice(0, 5));
        }
    }

    // Quick check: if keys are identical, just update values in each item
    let keysIdentical = newKeys.length === oldKeys.length;
    if (keysIdentical) {
        for (let i = 0; i < newKeys.length; i++) {
            if (newKeys[i] !== oldKeys[i]) {
                keysIdentical = false;
                break;
            }
        }
    }

    if (keysIdentical) {
        // Keys are the same - update each item in place
        let insertPoint = placeholder;
        for (let i = 0; i < newChildren.length; i++) {
            const newChild = newChildren[i];
            const oldChild = oldChildren[i];
            const key = newChild?.key;
            const oldItem = oldItemMap.get(key);

            if (!oldItem) {
                // Item exists but no old data - shouldn't happen, fallback to full reinstantiation
                return null;
            }

            // Check if structure is the same (ignoring key and _itemValues)
            const sameStructure = isSameStructure(newChild, oldChild);

            if (sameStructure && oldItem.valuesRef) {
                // Same structure and we have a reactive values container
                // Just update the container - effects will re-run automatically
                const newValues = newChild._itemValues || [];
                setCellValues(oldItem.valuesRef, newValues);

                // Reuse the record itself: copying it would snapshot a live
                // `nodes` getter back into a plain array.
                oldItem.compiled = newChild;
                newItemMap.set(key, oldItem);
                const itemNodes = oldItem.nodes;
                allNodes.push(...itemNodes);
                allEffects.push(...oldItem.effects);
                if (itemNodes.length > 0) insertPoint = itemNodes[itemNodes.length - 1];
            } else {
                // Structure changed (or item has no reactive values container,
                // which shouldn't happen) - reinstantiate this item
                removeItem(oldItem);
                const { fragment, record } = createItem(newChild, component, slotInSvg);
                insertPoint.after(fragment);
                const nodes = record.nodes;
                if (nodes.length > 0) insertPoint = nodes[nodes.length - 1];

                newItemMap.set(key, record);
                allNodes.push(...nodes);
                allEffects.push(...record.effects);
            }
        }

        return { nodes: allNodes, effects: allEffects, itemMap: newItemMap };
    }

    // Keys changed - only do proper keyed reconciliation with explicit keys
    // Index-based keys don't represent item identity, so reordering would cause
    // incorrect DOM reuse (e.g., item at index 0 removed, item 1 becomes 0)
    if (!hasExplicitKeys) {
        // Return null to trigger full re-instantiation
        return null;
    }

    // Reuse DOM for items that exist in both old and new lists
    const newKeySet = new Set(newKeys);

    // Step 1: Remove items that are no longer present
    // (Their dispose() will clean up DOM thanks to our enhanced disposal)
    for (const [oldKey, oldItem] of oldItemMap) {
        if (!newKeySet.has(oldKey)) {
            removeItem(oldItem);
        }
    }

    // Step 2: Decide reuse per new child (same key AND same template shape -
    // a key can keep its identity while switching template shape)
    const reuse = new Array(newChildren.length).fill(null);
    for (let i = 0; i < newChildren.length; i++) {
        const newChild = newChildren[i];
        const existing = newChild ? oldItemMap.get(newChild.key) : null;
        if (existing && isSameStructure(newChild, existing.compiled)) {
            reuse[i] = existing;
        } else if (existing) {
            // Same key, different template - dispose the stale item, rebuild below
            removeItem(existing);
        }
    }

    // Step 3: Find which reused items keep their DOM position. Items whose old
    // positions form the longest increasing subsequence are already in correct
    // relative order - only the rest move. This minimizes DOM moves (e.g.
    // moving one item to the end moves 1 item, not n-1).
    const oldIndexByKey = new Map();
    for (let i = 0; i < oldKeys.length; i++) {
        if (!oldIndexByKey.has(oldKeys[i])) {
            oldIndexByKey.set(oldKeys[i], i);
        }
    }
    const reusedPositions = [];
    for (let i = 0; i < newChildren.length; i++) {
        if (reuse[i]) {
            reusedPositions.push({ i, v: oldIndexByKey.get(newChildren[i].key) });
        }
    }
    const stableIndices = longestIncreasingIndices(reusedPositions);

    // Step 4: Build new list, moving/creating only what's needed
    let insertPoint = placeholder;
    // onReorder (opt-in, each()/memoEach() options): called before the first move
    // of this update; what it returns runs after the last, even if a row throws
    let afterMoves;
    let failed = false, first, reconciled = false;

    try {
        for (let i = 0; i < newChildren.length; i++) {
            const newChild = newChildren[i];
            const key = newChild?.key;
            const existingItem = reuse[i];

            if (existingItem) {
                // Reuse existing item - update values if needed
                if (existingItem.valuesRef) {
                    const newValues = newChild._itemValues || [];
                    setCellValues(existingItem.valuesRef, newValues);
                }

                // One walk per item: `nodes` may be a live DOM range.
                const itemNodes = existingItem.nodes;

                if (!stableIndices.has(i) && itemNodes[0] &&
                    itemNodes[0].previousSibling !== insertPoint) {
                    // Not part of the stable subsequence - move after insertPoint
                    if (afterMoves === undefined) {
                        // null, not undefined, once called: a callback may return nothing
                        afterMoves = (onReorder && onReorder(reuse.flatMap(r => (r ? r.nodes : [])))) || null;
                    }
                    for (const node of itemNodes) {
                        moveNodeAfter(insertPoint, node);
                        insertPoint = node;
                    }
                } else if (itemNodes.length > 0) {
                    // Stable (or already in place) - just advance insertPoint
                    insertPoint = itemNodes[itemNodes.length - 1];
                }

                // Reuse the record itself - copying it would snapshot a live range.
                existingItem.compiled = newChild;
                newItemMap.set(key, existingItem);
                allNodes.push(...itemNodes);
                allEffects.push(...existingItem.effects);
            } else {
                const { fragment, record } = createItem(newChild, component, slotInSvg);
                insertPoint.after(fragment);
                const nodes = record.nodes;
                if (nodes.length > 0) {
                    insertPoint = nodes[nodes.length - 1];
                }

                newItemMap.set(key, record);
                allNodes.push(...nodes);
                allEffects.push(...record.effects);
            }
        }
        reconciled = true;
    } catch (e) { failed = true; first = e; }
    // The reconcile's own error is the one thrown; a hook error after it goes to a timer
    if (typeof afterMoves === 'function') {
        try { afterMoves(); } catch (e) { if (failed) throwLater(e); else { failed = true; first = e; } }
    }
    // The moves are done when only the hook threw: the caller saves this result, then rethrows
    if (failed && reconciled) return { nodes: allNodes, effects: allEffects, itemMap: newItemMap, hookFailed: true, hookError: first };
    if (failed) throw first;

    // Sanity check: if we have children but no nodes were created, something went
    // wrong - EXCEPT when every child is the empty template. A keyed list whose
    // items are all a when() with no matching branch legitimately renders
    // nothing; treating that as a failure logged on every update and threw away
    // all DOM reuse (it would recover, then trip again on the next update).
    if (allNodes.length === 0 && newChildren.some(c => c && !isEmptyChild(c))) {
        console.warn('[Fine-grained] updateKeyedList: Expected', newChildren.length, 'items but created 0 nodes');
        return null;  // Force re-instantiation
    }

    return { nodes: allNodes, effects: allEffects, itemMap: newItemMap };
}

/**
 * Find the longest increasing subsequence of position values.
 * Used by keyed reconciliation: reused items whose old positions form an
 * increasing subsequence are already in correct relative order and don't
 * need to move. O(n log n) patience sorting with predecessor links.
 *
 * @param {Array<{i: number, v: number}>} positions - new-list index (i) and old position (v)
 * @returns {Set<number>} Set of new-list indices (i) that are part of the LIS
 */
function longestIncreasingIndices(positions) {
    const tails = [];  // tails[len-1] = index into positions[] of smallest tail value for an LIS of that length
    const prev = new Array(positions.length).fill(-1);

    for (let k = 0; k < positions.length; k++) {
        const v = positions[k].v;
        // Binary search: first tail with value >= v
        let lo = 0, hi = tails.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (positions[tails[mid]].v < v) {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        if (lo > 0) {
            prev[k] = tails[lo - 1];
        }
        tails[lo] = k;
    }

    // Walk back from the end of the longest subsequence
    const result = new Set();
    let k = tails.length > 0 ? tails[tails.length - 1] : -1;
    while (k >= 0) {
        result.add(positions[k].i);
        k = prev[k];
    }
    return result;
}

/**
 * Check if two compiled children have the same structure (ignoring key and values)
 */
function isSameStructure(a, b) {
    if (!a || !b) return a === b;
    if (a._branch !== b._branch) return false;      // of a when() that is the whole item
    // Keyed children carry _src: the compiled template node they were derived
    // from, which has stable identity via the template cache. This catches
    // items switching between different templates that happen to share the
    // same tag/child-count (a shallow shape comparison cannot tell them apart).
    // The (statics, index) fallback survives cache eviction: a recompiled row
    // template is a new object, but the same statics + child position proves
    // it is the same template.
    if (a._src && b._src) {
        return a._src === b._src ||
            !!(a._src._statics && a._src._statics === b._src._statics &&
               a._src._staticsIndex === b._src._staticsIndex);
    }
    // Fallback shape comparison for children without provenance
    if (a.op !== b.op) return false;
    if (a.tag !== b.tag) return false;
    // For fragments, check children count
    if (a.children?.length !== b.children?.length) return false;
    return true;
}

/**
 * Instantiate a single node (dispatcher)
 * @param {boolean} [inSvg=false] - Whether we're inside an SVG context
 */
function instantiateNode(node, values, component, parent, effects, inSvg = false) {
    if (!node) return;

    switch (node.op) {
        case OP.STATIC:
            instantiateStatic(node, parent, inSvg);
            break;
        case OP.SLOT:
            instantiateSlot(node, values, component, parent, effects, inSvg);
            break;
        case OP.TEXT:
            instantiateText(node, parent);
            break;
        case OP.ELEMENT:
            instantiateElement(node, values, component, parent, effects, inSvg);
            break;
        case OP.FRAGMENT:
            instantiateFragment(node, values, component, parent, effects, inSvg);
            break;
    }
}

/**
 * Instantiate a static node by cloning pre-built DOM.
 * Uses importNode to ensure the clone is in the current document context,
 * which is important for custom elements to use the correct registry.
 *
 * When in SVG context, static templates may need namespace correction since
 * they were compiled without knowing they'd be inside an SVG.
 */
function instantiateStatic(node, parent, inSvg = false) {
    if (node.template) {
        // Use importNode to clone the DOM into the current document.
        // This ensures custom elements are constructed using the current
        // document's CustomElementRegistry (important for cross-context cloning).
        const clone = document.importNode(node.template, true);

        // If we're in SVG context, correct the clone's namespace. fixSvgNamespace
        // handles a single element root as well as a multi-root DocumentFragment
        // (a mapped html`` fragment with several top-level SVG elements clones to
        // a fragment, whose nodeType is not ELEMENT_NODE — the old guard skipped
        // it and the children never painted).
        if (inSvg) {
            parent.appendChild(fixSvgNamespace(clone));
        } else {
            parent.appendChild(clone);
        }
    }
    // If template is null, nothing to render (empty result)
}

/**
 * Fix SVG namespace for a node and its descendants.
 * Used when static templates / raw() fragments are instantiated inside SVG
 * context — they were built in the HTML namespace (the compiler and
 * <template>.innerHTML don't know they'll land inside an <svg>), so their
 * elements would be HTMLUnknownElements that never paint.
 *
 * Handles a single element root, a multi-root DocumentFragment (e.g. a mapped
 * fragment or raw() string with several top-level SVG elements), and passes
 * text/comment nodes through untouched.
 */
function fixSvgNamespace(element) {
    // DocumentFragment: fix each element child in place, return the fragment.
    if (element.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
        for (const child of [...element.childNodes]) {
            if (child.nodeType === Node.ELEMENT_NODE) {
                element.replaceChild(fixSvgNamespace(child), child);
            }
        }
        return element;
    }

    // Non-element nodes (text, comment) need no namespace correction.
    if (element.nodeType !== Node.ELEMENT_NODE) {
        return element;
    }

    // If already in SVG namespace, no fix needed
    if (element.namespaceURI === SVG_NS) {
        return element;
    }

    // Recreate element with SVG namespace
    const lowerTag = element.tagName.toLowerCase();
    const fixed = document.createElementNS(SVG_NS, SVG_TAG_CASE.get(lowerTag) || lowerTag);

    // Copy attributes
    for (const attr of element.attributes) {
        fixed.setAttribute(SVG_ATTR_CASE.get(attr.name) || attr.name, attr.value);
    }

    // Recursively fix children. A snapshot, not a firstChild loop: a recreated
    // child leaves its original in place, so firstChild never advances.
    for (const child of [...element.childNodes]) {
        fixed.appendChild(child.nodeType === Node.ELEMENT_NODE ? fixSvgNamespace(child) : child);
    }

    return fixed;
}

/**
 * Instantiate a text node
 */
function instantiateText(node, parent) {
    if (node.value != null) {
        parent.appendChild(document.createTextNode(node.value));
    }
}

/**
 * Compute the keyed compiled children for a memoEach() vnode, applying the
 * two-cache-rotation memoization. Single implementation shared by the keyed
 * fast path and the initial memoEach handler in instantiateSlot - these were
 * duplicated (~130 lines) and had already diverged (the fast path did not
 * clear an explicit cache on deps change).
 *
 * Mutates memoState (the slot-scoped cache state): prevCache/currCache are
 * rotated here; prevDeps is updated on deps change; prevChildren is managed
 * by the callers.
 *
 * @param {Object} value - The memoEach() marker vnode
 * @param {{prevCache: Map|null, currCache: Map|null, prevDeps: Array|null, prevChildren: Array|null, path: string, branch: string}} memoState
 * @param {Object} component - Component instance (render context for mapFn)
 * @returns {Array} Keyed compiled children (each()-fragment shape)
 */
function computeMemoEachChildren(value, memoState, component) {
    const { _array: array, _mapFn: mapFn, _keyFn: keyFn, _explicitCache: explicitCache, _trustKey: trustKey, _deps: deps, _memo: memoFn } = value;

    // Explicit cache (backward compatibility) is used INSTEAD of the
    // slot-level rotating caches when supplied.
    const useExplicitCache = explicitCache instanceof Map ? explicitCache :
                             explicitCache?.itemCache ? explicitCache.itemCache : null;

    // Another branch of a when(): its rows are not the cached ones
    if (memoState.branch !== memoState.path) {
        memoState.prevCache = memoState.currCache = null;
        memoState.branch = memoState.path;
    }

    // Deps changed -> bust all caches (every item re-renders)
    if (deps) {
        let depsChanged = false;
        if (!memoState.prevDeps || memoState.prevDeps.length !== deps.length) {
            depsChanged = true;
        } else {
            for (let i = 0; i < deps.length; i++) {
                if (deps[i] !== memoState.prevDeps[i]) {
                    depsChanged = true;
                    break;
                }
            }
        }
        if (depsChanged) {
            memoState.prevCache = null;
            memoState.currCache = null;
            if (useExplicitCache) useExplicitCache.clear();
        }
        memoState.prevDeps = deps;
    }

    // New current cache for this render; the rotation below prunes entries
    // whose keys have left the array (two renders of absence = collected).
    const newCurrCache = new Map();

    // Single pass: key is computed once per item and reused for both the
    // cache lookup and toKeyedChild (keyed children for list reconciliation).
    const children = [];
    for (let index = 0; index < array.length; index++) {
        const item = array[index];
        const key = keyFn(item, index);

        // The current cache may already hold the key (duplicate keys in the
        // array). trustKey skips the item-reference check.
        let result;
        const cachedCurr = newCurrCache.get(key);
        const cachedPrev = useExplicitCache ? useExplicitCache.get(key) :
                           (memoState.currCache?.get(key) || memoState.prevCache?.get(key));
        const memo = memoFn ? memoFn(item, index) : undefined;
        if (cachedCurr && (trustKey || cachedCurr.item === item) && Object.is(cachedCurr.memo, memo)) {
            result = cachedCurr.result;
        } else if (cachedPrev && (trustKey || cachedPrev.item === item) && Object.is(cachedPrev.memo, memo)) {
            newCurrCache.set(key, cachedPrev);
            if (useExplicitCache) useExplicitCache.set(key, cachedPrev);
            result = cachedPrev.result;
        } else {
            // Cache miss - render and cache. No key/_src stamping here:
            // toKeyedChild() below is the canonical keyed-child producer and
            // nothing reads `result` in between.
            result = mapFn(item, index);
            const cacheEntry = { item, result, memo };
            newCurrCache.set(key, cacheEntry);
            if (useExplicitCache) useExplicitCache.set(key, cacheEntry);
        }

        // Keyed children (each()-fragment shape) for list reconciliation
        const child = toKeyedChild(result, key);
        if (child) children.push(child);
    }

    // Rotate caches: previous = current, current = new.
    // The old previous cache is garbage collected (automatic pruning).
    memoState.prevCache = memoState.currCache;
    memoState.currCache = newCurrCache;

    return children;
}

/* ------------------------------------------------- slot values: one answer */

/**
 * What kind of value a slot has been handed. ONE classifier for the ordinary
 * slot and the contain() boundary (tests/framework/slot-relations.test.js
 * holds them to agreeing). Order matters: a contain() marker is also an html
 * marker, and a marker with nothing to render is 'empty', not text.
 */
function slotKind(value) {
    if (value == null || value === false) return 'empty';
    if (isContain(value)) return value._renderFn ? 'contain' : 'empty';
    if (isMemoEach(value)) return 'memoEach';
    if (isHtml(value)) return value._compiled ? 'html' : 'empty';
    if (isRaw(value)) return 'raw';
    if (isDeferredChild(value)) return 'deferred';
    if (value instanceof Node) return 'node';
    if (Array.isArray(value)) return 'array';
    return 'text';
}

/**
 * Turn one slot value into DOM. Returns what to insert, the nodes it
 * contributes (a fragment empties on insert, so it can be neither a cleanup
 * record nor an insertion point), the effects that keep it live, and - for an
 * html`` template rendered with `reuse` - the reactive values container that
 * lets the same structure be updated in place next time.
 *
 * Not for 'array' (materializeArray walks one), nor 'contain' or 'memoEach',
 * whose state is owned by the slot they sit in.
 */
function materialize(value, kind, component, slotInSvg, reuse = false) {
    switch (kind) {
        case 'html': {
            const rawValues = value._values || [];
            const valuesRef = reuse ? valuesCell(rawValues) : null;
            const { fragment, effects } = instantiateTemplate(
                value._compiled,
                valuesRef ? wrapReactiveValues(rawValues, valuesRef) : rawValues,
                component,
                slotInSvg
            );
            return { insert: fragment, nodes: [...fragment.childNodes], effects, valuesRef, compiled: value._compiled };
        }
        case 'raw': {
            const content = parseRawHTML(value, slotInSvg);
            return { insert: content, nodes: [...content.childNodes], effects: [] };
        }
        case 'deferred': {
            // A child written between a component's tags renders in the
            // PARENT's reactive context, owned by the parent's compute effect
            // so it is disposed when the parent re-renders rather than left
            // orphaned in the child's tree.
            const { compiled, values: childValues, parentComponent } = value;
            const parentEffect = parentComponent?._computeEffect;
            const run = () => instantiateTemplate(compiled, childValues, parentComponent, slotInSvg);
            const { fragment, effects } = parentEffect ? runAsEffect(parentEffect, run) : run();
            return { insert: fragment, nodes: [...fragment.childNodes], effects };
        }
        case 'node': {
            const nodes = value.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? [...value.childNodes] : [value];
            return { insert: value, nodes, effects: [] };
        }
        default: {
            // Safe: textContent can never be parsed as HTML
            const textNode = document.createTextNode(String(value));
            return { insert: textNode, nodes: [textNode], effects: [] };
        }
    }
}

/**
 * Render an each()/memoEach() fragment's keyed children, one record per item
 * so the slot can reconcile them by key next time (updateKeyedList). The one
 * way a keyed list is first put on the page, for the slot and for a contain()
 * boundary alike.
 */
function materializeKeyed(value, insertPoint, component, slotInSvg) {
    const itemMap = new Map();
    const nodes = [];
    const effects = [];
    for (const child of value._compiled.children) {
        const { fragment, record } = createItem(child, component, slotInSvg);
        insertWithoutParentTracking(insertPoint, fragment);
        if (record.nodes.length > 0) insertPoint = record.nodes[record.nodes.length - 1];
        itemMap.set(child.key, record);
        nodes.push(...record.nodes);
        effects.push(...record.effects);
    }
    return { nodes, effects, itemMap };
}

/**
 * The items an array of slot values really holds: a when() item is the branch
 * it selects, an empty branch is no item at all, and an array - whether it was
 * written as one or only became one when a when() resolved - is its items.
 *
 * Resolving and flattening have to interleave. Flattening first leaves an
 * array that a branch returns unflattened, and the refusals below run on the
 * result of this walk, so such an item reached materialize() as an array and
 * was stringified past them.
 */
function flattenSlotItems(items, out = []) {
    for (const raw of items) {
        const item = resolveWhen(raw);
        if (item === EMPTY_WHEN_RESULT) continue;
        if (Array.isArray(item)) flattenSlotItems(item, out);
        else out.push(item);
    }
    return out;
}

/**
 * Walk an array of slot values, inserting each after the last - over the items
 * flattenSlotItems() says it holds, whose thunks run here and so are tracked by
 * the slot's effect.
 *
 * `allowHtml`: a bare array of html`` templates - almost always
 * `items.map(i => html`...`)` - has no keyed placeholders, so the DOM desyncs
 * the moment the list changes length; an ordinary slot refuses it before
 * inserting anything, and each() exists for that. Inside a contain() boundary
 * the whole boundary is replaced on any change, so there is nothing to desync
 * and the items render.
 */
function materializeArray(items, insertPoint, component, slotInSvg, allowHtml) {
    items = flattenSlotItems(items);
    // Refuse before inserting anything, so a bad item never leaves a
    // half-rendered slot behind. A contain() or memoEach() needs a slot of its
    // own to hold its state (the boundary effect, the memo cache) and an array
    // item is not one; stringifying the marker rendered "[object Object]".
    for (const item of items) {
        const kind = slotKind(item);
        if (kind === 'contain' || kind === 'memoEach') {
            throw new Error(
                `${kind}() cannot be an item of a slot array (it needs a slot): html\`\${` + kind + '(...)}`'
            );
        }
    }
    if (!allowHtml && items.some(isHtml)) {
        throw new Error(
            'An array of html`` templates in a slot is not supported (it desyncs the DOM) - ' +
            'use each(items, item => html`...`) or when(), not .map()'
        );
    }
    const nodes = [];
    const effects = [];
    for (const item of items) {
        const kind = slotKind(item);
        if (kind === 'empty') continue;
        const m = materialize(item, kind, component, slotInSvg);
        insertWithoutParentTracking(insertPoint, m.insert);
        if (m.nodes.length > 0) insertPoint = m.nodes[m.nodes.length - 1];
        nodes.push(...m.nodes);
        effects.push(...m.effects);
    }
    return { nodes, effects };
}

/**
 * Instantiate a dynamic slot (the core of fine-grained rendering)
 * @param {boolean} [inSvg=false] - Whether we're inside an SVG context
 */
/**
 * A memoEach() marker becomes the each() fragment its cache says it is. The
 * cache lives on the slot (memoState), so the slot and its contain() boundary
 * share one - a slot holds one or the other at a time. Stamped HTML_MARKER:
 * this is trusted framework-built output, and the html gate requires the
 * marker so untrusted data shaped like {_compiled:{fromEach:true}} cannot
 * reach it.
 */
function memoEachToFragment(value, memoState, component) {
    const compiledChildren = computeMemoEachChildren(value, memoState, component);
    // Saved for keyed diffing on the slot's next update
    memoState.prevChildren = compiledChildren;
    return {
        [HTML_MARKER]: true,
        _compiled: {
            fromEach: true,
            hasExplicitKeys: true,
            children: compiledChildren
        }
    };
}

function instantiateSlot(node, values, component, parent, effects, inSvg = false) {
    // SECURITY: interpolation inside an inline <script> would execute as
    // JavaScript when the element connects - no template value is trusted for
    // that. Static author-written script content is untouched; only dynamic
    // slots are refused.
    if (parent && parent.nodeType === Node.ELEMENT_NODE && parent.localName === 'script') {
        if (typeof console !== 'undefined') {
            console.warn(
                '[VDX Security] Refused to interpolate into <script> - pass data as props or json-*'
            );
        }
        return;
    }

    // SECURITY: a text slot under <style> becomes live CSS - apply the same
    // dangerous-construct refusal as the style attribute (see DANGEROUS_CSS).
    const parentIsStyle = parent && parent.nodeType === Node.ELEMENT_NODE && parent.localName === 'style';
    // The slot and its contain() boundary both put text here, so both ask
    const refuseStyleText = (value) => {
        if (!parentIsStyle || typeof value !== 'string' || !DANGEROUS_CSS.test(value)) return value;
        if (typeof console !== 'undefined') {
            console.warn(
                '[VDX Security] Refused a <style> text value containing a dangerous ' +
                'CSS construct (expression()/javascript:/@import/behavior).'
            );
        }
        return '';
    };

    // Create a placeholder comment for this slot
    const placeholder = document.createComment('');
    parent.appendChild(placeholder);

    // Determine SVG context for child content:
    // - If parent already told us we're in SVG, use that
    // - Otherwise, check if the actual parent element (not fragment) is SVG
    const slotInSvg = inSvg || (parent.namespaceURI === SVG_NS);

    // Track current nodes for this slot (for cleanup/replacement)
    let currentNodes = [];
    let currentEffects = [];
    let previousValue = undefined;
    let initialized = false;
    // For each() results: track per-item DOM state for keyed diffing
    let currentItemMap = null;  // Map<key, { nodes: [], effects: [], compiled: obj }>
    // Reactive container for child template values - allows updates without reinstantiation
    let currentValuesRef = null;

    // memoEach slot-level cache state - stable identity per DOM location.
    // prevCache/currCache (Map<key, {item, result}>) rotate each render for
    // automatic pruning; prevDeps invalidates on deps change; prevChildren
    // holds the last fromEach children for keyed diffing.
    // (See computeMemoEachChildren.)
    // path: the when() branches taken to what is rendered now; branch: to what the caches hold.
    const memoState = { prevCache: null, currCache: null, prevDeps: null, prevChildren: null, path: '', branch: '' };
    let slotPath = '';          // the slot's own part of path; a boundary adds the branches inside it
    // The caches go with their branch, also when the one shown between held no list to compare with:
    // and with them the last rows and deps, which hold what the rows made
    const forgetRows = () => { memoState.prevCache = memoState.currCache = memoState.prevChildren = memoState.prevDeps = null; };

    // contain() slot-level state - for DOM reuse across containEffect recreations
    let containPreviousCompiled = null;
    let containValuesRef = null;
    let containNodes = [];
    let containEffects = [];
    let containEffectRef = null;      // The active containEffect
    let containRenderFnRef = null;    // Mutable ref to current renderFn (updated on each render)
    let boundaryPath = '';            // The when() branches to what the boundary shows
    let containOwnsText = false;      // The lone text node shown is the boundary's own to edit

    // Drop what the boundary currently shows, and the memory of it
    const clearBoundary = () => {
        for (const oldNode of containNodes) oldNode.remove();
        for (const oldEffect of containEffects) {
            if (oldEffect.dispose) oldEffect.dispose();
        }
        containNodes = [];
        containEffects = [];
        containPreviousCompiled = null;
        containValuesRef = null;
        containOwnsText = false;
    };
    // ... and the boundary itself, when the slot moves to another kind or goes
    // away entirely. Slot-scoped rather than per-run because the slot's own
    // dispose has to reach it: a boundary's nodes are containNodes, which are
    // in currentNodes only until the boundary first re-renders.
    const cleanupContain = () => {
        if (containEffectRef) {
            containEffectRef.dispose();
            clearBoundary();
            containEffectRef = null;
            containRenderFnRef = null;
        }
    };

    // Slot effects are created while computeEffect is running, so they become
    // children of computeEffect via the ownership system. This ensures proper
    // cascading disposal when components unmount.
    const effect = createEffect(() => {
        // Get the value (may be a function for reactive access)
        let value = values[node.index];
        // Only call if marked as a value getter (not an actual function value)
        if (typeof value === 'function' && value[VALUE_GETTER]) {
            value = value();
        }

        // EARLY when() processing - the branch is selected BEFORE the
        // comparison below, so two renders of the same branch compare their
        // cached _compiled rather than two fresh when() markers. Thunks run
        // here, tracked by this effect; depth ordering (computeEffect at 0,
        // slots at 1+) guarantees the cached values are current first.
        memoState.path = '';
        value = resolveWhen(value, memoState);
        const flipped = memoState.path !== slotPath;
        slotPath = memoState.path;
        if (flipped) forgetRows();

        value = refuseStyleText(value);

        // Skip re-render if value is the same
        // For html templates, compare _compiled reference (the actual template structure)
        // This preserves child component state when slot content structure doesn't change
        if (initialized) {
            // Another branch of a when() is replaced, never patched: nothing below may reuse this one
            if (flipped) { cleanupContain(); previousValue = undefined; }
            else if (value === previousValue) return;
            // For html templates (but NOT contain), check if _compiled is the same - the child effects
            // will handle updating any changed values within. Contain is handled specially below.
            // memoEach is excluded too: every marker shares one _compiled, so an empty first
            // render (plain html, with a values container) would match here and never list.
            if (isHtml(value) && isHtml(previousValue) && !isContain(value) && !isMemoEach(value) &&
                isSameCompiled(value._compiled, previousValue._compiled)) {
                // Same template structure - update values reactively without re-instantiating
                // This preserves DOM state (focus, scroll position, input values, etc.)
                const newValues = value._values || [];

                // Update the reactive values container - child effects will re-run automatically
                if (currentValuesRef) {
                    setCellValues(currentValuesRef, newValues);
                    previousValue = value;
                    return;
                }
                // Fall through to re-instantiation if no valuesRef (shouldn't happen)
            }

            // For contain() vnodes with same _compiled, skip to contain handler (updates renderFn ref)
            // This is the fast path for contain() - no cleanup, just update renderFn
            if (isContain(value) && isContain(previousValue) && containEffectRef) {
                containRenderFnRef = value._renderFn;
                previousValue = value;
                return;
            }

            // Debug: Log re-instantiation - enable with window.__SLOT_DEBUG__ = true
            if (typeof window !== 'undefined' && window.__SLOT_DEBUG__) {
                const vComp = value?._compiled;
                const pComp = previousValue?._compiled;
                // Get template hint from tag or first child for identification
                const getHint = (compiled) => {
                    if (!compiled) return 'null';
                    if (compiled.tag) return compiled.tag;
                    if (compiled.children?.[0]?.tag) return 'frag:' + compiled.children[0].tag;
                    return compiled.op;
                };
                console.log('[SLOT] RE-INSTANTIATE', {
                    slotIndex: node.index,
                    valueType: isHtml(value) ? 'html' : isContain(value) ? 'contain' : isMemoEach(value) ? 'memoEach' : typeof value,
                    prevType: isHtml(previousValue) ? 'html' : isContain(previousValue) ? 'contain' : isMemoEach(previousValue) ? 'memoEach' : typeof previousValue,
                    compiledSame: vComp === pComp,
                    valueOp: vComp?.op,
                    prevOp: pComp?.op,
                    valueHint: getHint(vComp),
                    prevHint: getHint(pComp),
                });
            }

            // For contain() boundaries, we always recreate the containEffect (cheap)
            // but reuse DOM when the compiled template structure matches.
            // State is maintained at the slot level, not inside the containEffect.
            // This removes the fragile toString() comparison for call-site identity.

            // For memoEach() vnodes, convert to fromEach and do keyed diffing
            // This preserves DOM for items that haven't changed
            if (isMemoEach(value) && isMemoEach(previousValue) &&
                value._compiled === previousValue._compiled &&
                memoState.prevChildren && currentItemMap) {

                const newChildren = computeMemoEachChildren(value, memoState, component);

                // Do keyed diffing with previous children
                const result = updateKeyedList(
                    newChildren,
                    memoState.prevChildren,
                    currentItemMap,
                    placeholder,
                    component,
                    slotInSvg,
                    true,  // hasExplicitKeys
                    value._onReorder
                );

                if (result) {
                    currentNodes = result.nodes;
                    currentEffects = result.effects;
                    currentItemMap = result.itemMap;
                    memoState.prevChildren = newChildren;
                    previousValue = value;
                    if (result.hookFailed) throw result.hookError;
                    return;
                }
                // Fall through to full re-instantiation if keyed update failed
            }

            // For each() fragments, do smart keyed diffing
            // This preserves DOM for items that haven't changed structure
            // For index-based keys (no keyFn), only safe when keys are identical
            // updateKeyedList handles this: identical keys -> update in place,
            // changed keys + no explicit keys -> returns null to force re-instantiation
            const isFromEach = isHtml(value) && value._compiled?.fromEach;
            const wasFromEach = isHtml(previousValue) && previousValue._compiled?.fromEach;

            if (isFromEach && wasFromEach && currentItemMap) {
                const result = updateKeyedList(
                    value._compiled.children || [],
                    previousValue._compiled.children || [],
                    currentItemMap,
                    placeholder,
                    component,
                    slotInSvg,
                    value._compiled?.hasExplicitKeys,  // Pass flag for handling key changes
                    value._compiled?.onReorder
                );
                if (result) {
                    currentNodes = result.nodes;
                    currentEffects = result.effects;
                    currentItemMap = result.itemMap;
                    previousValue = value;
                    if (result.hookFailed) throw result.hookError;
                    return;
                }
                // Fall through to full re-instantiation if keyed update failed
            }
        }
        previousValue = value;
        initialized = true;

        // Clean up old nodes and their effects
        for (const oldNode of currentNodes) {
            oldNode.remove();
        }
        for (const oldEffect of currentEffects) {
            if (oldEffect.dispose) oldEffect.dispose();
        }
        currentNodes = [];
        currentEffects = [];
        currentItemMap = null;  // Reset keyed item tracking

        const kind = slotKind(value);
        if (kind === 'empty') {
            cleanupContain();
            return;
        }

        // Handle contain() - isolated reactive boundary
        // Creates its own effect that only tracks dependencies from its render function
        // State is maintained at slot level to enable DOM reuse across containEffect recreations
        if (kind === 'contain') {
            // If we already have a containEffect, just update the renderFn ref
            // The arrow function is recreated each parent render, but we reuse the containEffect
            // and let it call the updated renderFn via the mutable ref
            if (containEffectRef) {
                containRenderFnRef = value._renderFn;
                previousValue = value;  // Update for fast path on next render
                return;
            }

            // Store the initial renderFn - will be updated via containRenderFnRef on parent re-renders
            containRenderFnRef = value._renderFn;

            // Create an isolated effect for this boundary
            // Via ownership, this becomes a child of the slot effect, ensuring cascading disposal
            const newContainEffect = createEffect(() => {
                const CONTAIN_DEBUG = typeof window !== 'undefined' && window.__SLOT_DEBUG__;

                // Track props version - when props change, re-run this effect
                // Without this, contain() effects that read this.props won't update
                if (component._propsVersion) track(component._propsVersion, 'v');

                // Evaluate the render function in this isolated effect, through the
                // mutable ref so a parent re-render's new closure is the one called.
                // when() resolves as in an ordinary slot. A nested contain() has no
                // slot of its own to own a boundary, so its render function runs
                // inside this one.
                let result = containRenderFnRef();
                // '/' between the branches of one owner and the next: 'a/b' is not 'ab/'
                memoState.path = slotPath;
                for (;;) {
                    memoState.path += '/';
                    result = resolveWhen(result, memoState);
                    if (isContain(result) && result._renderFn) {
                        result = result._renderFn();
                        continue;
                    }
                    break;
                }
                if (boundaryPath !== memoState.path) { clearBoundary(); forgetRows(); }
                boundaryPath = memoState.path;
                result = refuseStyleText(result);
                let resultKind = slotKind(result);
                if (resultKind === 'memoEach') {
                    // Rendered as the list it is. The keyed-diff fast path is
                    // the slot's, not the boundary's: a boundary is replaced
                    // whole when its structure changes.
                    result = memoEachToFragment(result, memoState, component);
                    resultKind = 'html';
                }

                if (resultKind === 'empty') {
                    clearBoundary();
                    return;
                }

                if (resultKind === 'array') {
                    clearBoundary();
                    const { nodes, effects: arrayEffects } =
                        materializeArray(result, placeholder, component, slotInSvg, true);
                    containNodes = nodes;
                    containEffects = arrayEffects;
                    return;
                }

                if (resultKind === 'text') {
                    // The boundary's OWN lone text node is updated in place -
                    // opt() wraps expressions like ${this.state.count} this way.
                    // A text node the app handed over as a value is not its to
                    // edit; that is replaced like anything else.
                    const textValue = String(result);
                    if (containOwnsText && containNodes.length === 1) {
                        if (containNodes[0].textContent !== textValue) {
                            containNodes[0].textContent = textValue;
                        }
                    } else {
                        clearBoundary();
                        const textNode = document.createTextNode(textValue);
                        insertWithoutParentTracking(placeholder, textNode);
                        containNodes = [textNode];
                        containOwnsText = true;
                    }
                    return;
                }

                if (resultKind !== 'html') {
                    // raw, node, deferred
                    clearBoundary();
                    const m = materialize(result, resultKind, component, slotInSvg);
                    insertWithoutParentTracking(placeholder, m.insert);
                    containNodes = m.nodes;
                    containEffects = m.effects;
                    return;
                }

                // A keyed list is rendered whole; the boundary has no keyed
                // reconciliation of its own (a boundary is replaced when its
                // structure changes, and a fromEach fragment is fresh each render)
                if (result._compiled.fromEach && result._compiled.children?.length > 0) {
                    clearBoundary();
                    const keyed = materializeKeyed(result, placeholder, component, slotInSvg);
                    containNodes = keyed.nodes;
                    containEffects = keyed.effects;
                    return;
                }

                const rawValues = result._values || [];

                // Check if template structure is the same - can reuse DOM
                // Uses slot-level state so this works across containEffect recreations
                if (isSameCompiled(containPreviousCompiled, result._compiled) && containValuesRef) {
                    // Same template structure - just update values reactively
                    // Child effects will re-run automatically
                    setCellValues(containValuesRef, rawValues);
                    return;
                }

                // Different template structure - need to reinstantiate
                if (CONTAIN_DEBUG) {
                    const getHint = (compiled) => {
                        if (!compiled) return 'null';
                        if (compiled.tag) return compiled.tag;
                        if (compiled.children?.[0]?.tag) return 'frag:' + compiled.children[0].tag;
                        return compiled.op;
                    };
                    console.log('[CONTAIN] RE-INSTANTIATE', {
                        slotIndex: node.index,
                        compiledSame: containPreviousCompiled === result._compiled,
                        resultOp: result._compiled?.op,
                        prevOp: containPreviousCompiled?.op,
                        resultHint: getHint(result._compiled),
                        prevHint: getHint(containPreviousCompiled),
                    });
                }
                clearBoundary();
                const m = materialize(result, 'html', component, slotInSvg, true);
                containValuesRef = m.valuesRef;
                insertWithoutParentTracking(placeholder, m.insert);
                containNodes = m.nodes;
                containEffects = m.effects;
                containPreviousCompiled = m.compiled;
            }, { label: `contain:slot${node.index}` });

            // The slot disposes it (cleanupContain), so it is not in the template's effects list,
            // which would keep every one a flip replaced
            containEffectRef = newContainEffect;
            return;
        }

        // Clean up contain if we're switching to a different value type
        cleanupContain();

        // memoEach() is the each() fragment its slot-level cache says it is
        if (kind === 'memoEach') {
            value = memoEachToFragment(value, memoState, component);
        }

        // Handle html() template result (or the each() fragment memoEach became).
        // Require the HTML_MARKER symbol - a bare `value?._compiled?.fromEach`
        // check would let untrusted data forge a compiled tree.
        if (kind === 'html' || kind === 'memoEach') {
            // An each() fragment with keyed children: one record per item, so
            // the next update can reconcile by key
            if (value._compiled.fromEach && value._compiled.children?.length > 0) {
                const keyed = materializeKeyed(value, placeholder, component, slotInSvg);
                currentItemMap = keyed.itemMap;
                currentNodes = keyed.nodes;
                currentEffects = keyed.effects;
                return;
            }

            // Regular html() template (non-each), rendered through a reactive
            // values container so the same structure updates in place next time
            const m = materialize(value, 'html', component, slotInSvg, true);
            currentValuesRef = m.valuesRef;
            currentEffects = m.effects;
            // Pause tracking during DOM insertion to isolate child component effects
            insertWithoutParentTracking(placeholder, m.insert);
            currentNodes = m.nodes;
            return;
        }

        // Arrays (props.children, named slots): each item after the last
        if (kind === 'array') {
            const { nodes, effects: arrayEffects } =
                materializeArray(value, placeholder, component, slotInSvg, false);
            currentNodes = nodes;
            currentEffects = arrayEffects;
            return;
        }

        // raw, deferred, node, text
        const m = materialize(value, kind, component, slotInSvg);
        insertWithoutParentTracking(placeholder, m.insert);
        currentNodes = m.nodes;
        currentEffects = m.effects;
    }, { label: `slot:${node.index}` });

    // Wrap the effect to clean up DOM when disposed
    // This is critical: when a parent slot disposes child effects,
    // we must also clean up the DOM nodes those child effects created
    const originalDispose = effect.dispose;
    effect.dispose = () => {
        // Clean up DOM nodes created by this slot
        for (const node of currentNodes) {
            node.remove();
        }
        // Dispose nested effects (which will recursively clean their DOM)
        for (const childEffect of currentEffects) {
            if (childEffect.dispose) childEffect.dispose();
        }
        // A contain() boundary's DOM is not in currentNodes once it has
        // re-rendered - it is the boundary's own to remove
        cleanupContain();
        // Also remove the placeholder comment
        placeholder.remove();
        // Clear references
        currentNodes = [];
        currentEffects = [];
        currentItemMap = null;
        // Call original dispose to clear reactive tracking
        originalDispose();
    };

    effects.push(effect);
}

/**
 * Instantiate an element
 * @param {boolean} [inheritedSvg=false] - Whether we're inside an SVG context (passed from parent)
 */
function instantiateElement(node, values, component, parent, effects, inheritedSvg = false) {
    const tag = node.tag;
    // Check if we're creating an SVG element or are inside SVG context
    // Use inheritedSvg when parent is a DocumentFragment (no namespaceURI)
    const inSvg = tag === 'svg' || inheritedSvg || (parent && parent.namespaceURI === SVG_NS);
    const el = inSvg
        ? document.createElementNS(SVG_NS, SVG_TAG_CASE.get(tag) || tag)
        : document.createElement(tag);
    // Registry membership is resolved HERE rather than at compile time:
    // The one registry read left in the render path besides dispatch, and it
    // decides only HOW children reach the element: a registered component
    // takes deferred descriptors and instantiates them where its template
    // puts them; anything else - a class not imported yet, a third-party
    // custom element - gets live light DOM. On upgrade a component adopts that
    // light DOM as the same nodes (connectedCallback), so the two deliveries
    // converge; tests/attr-matrix/relations.js "children" holds them to it.
    // Keyed on the registry rather than tag shape because a third-party
    // element needs its light DOM, and a descriptor expando would shadow the
    // accessor a later VDX registration installs.
    const isCustomElement = !inSvg && componentDefinitions.has(tag);
    // Spec-based rather than registry-based: an unregistered hyphenated tag still
    // takes component attribute semantics. Both are namespace-guarded - an
    // autonomous custom element is HTML-namespace by definition, so a hyphenated
    // name inside <svg> is just an SVG element.
    const isCustomTag = !inSvg && (node.isCustomTag ?? tag.includes('-'));

    // Apply static props - always apply directly since this is initial instantiation
    // (Deferring would cause FOUC as element appears without attributes)
    if (node.staticProps) {
        for (const [name, value] of Object.entries(node.staticProps)) {
            if (isCustomTag) {
                // A literal on a component is a prop delivery, which only the
                // sink can make; it takes HTML semantics first (literalAttrValue)
                applyAttributeDirect(el, name, literalAttrValue(name, value, true), true);
            } else {
                // The one literal writer, shared with the compiler's static path
                writeLiteralAttr(el, name, value, inSvg);
            }
        }
    }

    // Apply dynamic props (create effects)
    for (const { name, def } of node.dynamicProps || []) {
        // Handle ref separately
        if (def.refName !== undefined) {
            if (component && component.refs) {
                component.refs[def.refName] = el;
                effects.push({
                    dispose() {
                        if (component.refs[def.refName] === el) {
                            delete component.refs[def.refName];
                        }
                    }
                });
            }
            continue;
        }

        // Create effect for dynamic prop
        // First run applies directly (no deferring) to avoid FOUC
        // Subsequent runs defer to batch DOM updates
        let isFirstRun = true;
        // Raw value= only: x-model is unchanged (it already re-runs only on its own key).
        const textValue = !isCustomTag && name === 'value' && def.xModel === undefined && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA');
        const effect = createEffect(() => {
            const value = resolveDynamicProp(name, def, values, component);
            if (textValue && isRule1Field(el) && !textBindingChanged(el, value)) {
                isFirstRun = false;
                return;
            }
            if (isFirstRun) {
                isFirstRun = false;
                applyAttributeDirect(el, name, value, isCustomTag);
            } else {
                applyAttribute(el, name, value, isCustomTag);
            }
        }, { label: `prop:${name}@${node.tag || 'el'}` });
        effects.push(effect);
    }

    // Apply events
    for (const { name, def } of node.events || []) {
        const handler = resolveEventHandler(name, def, values, component);
        if (handler) {
            // Handle special events
            // on-click-outside-stop arrives as 'click-outside' + the stop modifier
            if (name === 'clickoutside' || name === 'click-outside') {
                setupClickOutside(el, handler, effects);
            } else {
                // -passive registers a passive listener so touch/wheel handlers
                // don't block scrolling. Incompatible with -prevent (the browser
                // ignores preventDefault in passive listeners).
                const modifiers = def.modifiers || (def.modifier ? [def.modifier] : []);
                let listenerOptions;
                if (modifiers.includes('passive')) {
                    if (modifiers.includes('prevent')) {
                        console.warn(`[Events] on-${name}: -passive conflicts with -prevent; ignoring -passive`);
                    } else {
                        listenerOptions = { passive: true };
                    }
                }
                el.addEventListener(name, handler, listenerOptions);
                effects.push({
                    dispose() {
                        el.removeEventListener(name, handler, listenerOptions);
                    }
                });
            }
        }
    }

    // Handle children
    if (isCustomElement && node.children && node.children.length > 0) {
        // For custom elements, create deferred child descriptors
        const deferredChildren = [];
        const namedSlots = Object.create(null);

        for (const child of node.children) {
            const childValues = child._itemValues !== undefined ? child._itemValues : values;
            const slotName = getSlotName(child);

            const deferred = createDeferredChild(
                child,
                childValues,
                component  // Parent component for context
            );

            if (slotName) {
                deferred.slotName = slotName;
                if (!namedSlots[slotName]) {
                    namedSlots[slotName] = [];
                }
                namedSlots[slotName].push(deferred);
            } else {
                deferredChildren.push(deferred);
            }
        }

        // Set on element for custom element to pick up
        el._vdxChildren = deferredChildren;
        el._vdxSlots = Object.keys(namedSlots).length > 0 ? namedSlots : {};
    } else {
        // Regular element - instantiate children directly
        // Pass SVG context so children know to use SVG namespace
        for (const child of node.children || []) {
            const childValues = child._itemValues !== undefined ? child._itemValues : values;
            instantiateNode(child, childValues, component, el, effects, inSvg);
        }
    }

    // Detach from the parent effect context during mount so a child
    // component's state does not become a dependency of the parent's effect.
    // Tag shape: an element whose class registers later upgrades with the
    // same connectedCallback, and there is nothing to track for a tag that
    // never does.
    if (isCustomTag) {
        withoutTracking(() => {
            parent.appendChild(el);
        });
    } else {
        parent.appendChild(el);
    }
}

/**
 * Instantiate a fragment
 * @param {boolean} [inSvg=false] - Whether we're inside an SVG context
 */
function instantiateFragment(node, values, component, parent, effects, inSvg = false) {
    for (const child of node.children || []) {
        const childValues = child._itemValues !== undefined ? child._itemValues : values;
        instantiateNode(child, childValues, component, parent, effects, inSvg);
    }
}

/**
 * Apply an attribute/property to an element directly (no queueing).
 * Called during initial render or when committing deferred updates.
 */
/** The prop name a template's attribute spelling refers to. */
function propNameFor(name) {
    return name.includes('-') ? kebabToCamel(name) : name;
}

/**
 * A value that has no faithful text form. String()-ing one writes
 * "[object Object]" or a whole function body into the DOM, and anything reading
 * the attribute back - a component's own prop among them - is handed that text.
 */
function isNonRenderable(value) {
    return typeof value === 'object' || typeof value === 'function' ||
        typeof value === 'symbol';
}

function applyAttributeDirect(el, name, value, isCustomTag) {
    // HTML boolean-attribute semantics apply to native HTML elements only. SVG
    // has no boolean attributes - `disabled` on a <g> is an ordinary attribute -
    // which is why the compiler's static path carries `&& !isSvgElement`. Read
    // it off the element so both sinks agree without threading another flag.
    const notHtmlElement = isCustomTag || el.namespaceURI === SVG_NS;
    const lname = typeof name === 'string' ? name.toLowerCase() : name;

    // Phase 1 - refuse, then normalise. SECURITY, at the actual DOM sink so it
    // covers the immediate and the deferred-commit path alike.
    //
    // isRefusedAttr() is shared with the compiler's static path so literal
    // text gets the same answer. Keyed on the TAG SHAPE, not on registry
    // membership: keying it on the registry silently dropped every `on*` prop
    // handed to a component whose class had not loaded. A string assigned to
    // a real handler property (el.onclick) is nulled by WebIDL rather than
    // compiled, and an unknown `on*` name is not an event handler content
    // attribute - both pinned in component-attr-contract.test.js "a script
    // sink on a hyphenated tag".
    if (isRefusedAttr(lname, isCustomTag)) {
        if (typeof console !== 'undefined') console.warn(refusedAttrMessage(name));
        return;
    }
    value = sanitizeUrlAttr(el, lname, value);

    // Phase 2 - host-applied. A name whose meaning belongs to the element
    // itself, component or not: `hidden` hides the host, `contenteditable`
    // edits it, `class` and `style` dress it. Consulted ONCE, from a table
    // (host-attrs.js), so no rung below can pre-empt it and "no rung claimed
    // it" cannot happen silently. Each rule handles nullish itself.
    //
    // On a component the value ALSO takes the ownership path a declared prop
    // takes - the owner with its type intact, or the side channel for the
    // upgrade to read - because cl-code-editor declares `spellcheck` to
    // forward it, and a lazily registered class must see the same value an
    // eager one does. On a component a name is host-applied in its HTML spelling, or
    // with a dash in any case (`aria-Hidden`): a template's `contentEditable` is the
    // component's prop and nothing else (owner, 2026-12-21: "you get what you
    // write"), and goes to ownership below.
    // The write is also made for an owner whose setter throws (a third-party
    // accessor) and for the unowned case, under _suppressAttributeChange,
    // because a write to an observed attribute would re-derive the prop from its
    // string form - but a nested mirror clears that flag (it is not re-entrant), so
    // the value written must agree with what the owner stored: for undefined, the
    // owner's resolved default. It is skipped when a newer commit of the prop
    // landed while the owner was told: the owner's handler wrote the prop, or ran
    // a nested flushSync(), and its mirror already wrote the newer value. That needs
    // the mirror to be the host attribute, so only a lowercase name is skipped: the
    // prop behind `data-testId` mirrors to data-test-id. Commit stamps compare within
    // one framework copy (one per page). A third-party owner leaves no commit, so
    // its nested flushSync() still ends with this older write (pinned in
    // component-attr-contract.test.js).
    const host = isCustomTag && name !== lname && !name.includes('-') ? null : hostAppliedRule(el, name);
    if (host) {
        if (isCustomTag) {
            el._suppressAttributeChange = true;
            let hostFailed = false, hostFirst;
            const prop = propNameFor(name), mark = seqCounter;
            try { deliverToOwner(el, prop, value); } catch (e) { hostFailed = true; hostFirst = e; }
            // The owner's error is the one thrown; a host-rule error after it goes to a timer
            try {
                const r = value === undefined && el._resolveProp ? el._resolveProp(prop, value) : undefined;
                // mark + 1 is this write's own commit (component-props.js commitProp)
                if (!(name === lname && el._pchg && el._pchg[prop] > mark + 1)) host(el, name, r ? r.value : value);
            } catch (hostError) {
                if (hostFailed) throwLater(hostError); else { hostFailed = true; hostFirst = hostError; }
            } finally {
                el._suppressAttributeChange = false;
            }
            if (hostFailed) throw hostFirst;
            return;
        }
        host(el, name, value);
        return;
    }

    // Phase 3 - ownership. Who owns the name decides what the value becomes.
    if (isCustomTag) {
        applyComponentAttr(el, name, value);
    } else {
        applyNativeAttr(el, name, value, notHtmlElement);
    }
}

/* --------------------------------------------------------------- ownership */

/**
 * Everything a component is handed, under ONE rule: the prop is the contract
 * and carries the ${} value with its type intact; the attribute is a devtools
 * mirror, and a mirror can only hold strings. The attribute keeps its kebab
 * spelling; only the prop is renamed (propNameFor).
 *
 * A declared prop on a VDX component, or a web component's own accessor,
 * takes the value directly - component.js's setter maintains the mirror
 * under _suppressAttributeChange, so no attributeChangedCallback fires and
 * propsChanged fires once. This must never reach the inherited `name in el`
 * branch: half of HTMLElement's surface - id, title, lang, dir, slot -
 * collides with ordinary prop names, and routing a prop through the
 * inherited DOM property silently coerces it (the string 'false' became
 * true, null became "null").
 *
 * Nothing owns the name yet - most often a component whose class has not
 * been imported - so the real value goes to the side channel for the
 * upgrade to pick up with its type intact (pending-props.js). An inherited
 * DOM attribute in its HTML spelling still means what it means on any element -
 * `title="${t}"` must stay a tooltip - and any other name mirrors a primitive so devtools
 * shows something readable. An object or a function does neither: every
 * inherited name is string- or number-typed, so assigning one only
 * stringifies it, and a stale mirror is CLEARED rather than left showing the
 * previous render.
 */
/**
 * The value reaches whoever owns the name: a class's own accessor (a VDX
 * prop, or a third-party element's) takes it with its type intact; otherwise
 * it is recorded for the upgrade to read (pending-props.js), undefined included:
 * the upgrade resolves it to the prop default, as an early render does.
 * Returns whether an owner took it.
 */
function deliverToOwner(el, propName, value) {
    if (isOwnElementProp(el, propName)) {
        el[propName] = value;
        return true;
    }
    recordPendingProp(el, propName, value);
    return false;
}

// React's names for two attributes every element has, used where the component declares no such prop
const REACT_NAMES = { __proto__: null, className: 'class', tabIndex: 'tabindex' };

/**
 * The attribute a template's name is written and removed as on a component: camelCase as its kebab form, which is
 * the mirror an owner writes and what a late-registered one reads. A capital-first name (`-hidden` would be no
 * attribute name) and a name that has a dash already are written as spelled.
 */
function attrNameFor(name, owned) {
    if (!/^[^A-Z-][^-]*[A-Z][^-]*$/.test(name)) return name;
    return (!owned && REACT_NAMES[name]) || toKebabCase(name);
}

// element -> the converted names (`className`) whose attribute the template has written. The attribute is also
// reachable under its own name (`class`), so an empty value removes it only if this name wrote it.
const convertedWrites = new WeakMap();

function removeConverted(el, name, attr) {
    if (attr !== name) {
        const names = convertedWrites.get(el);
        if (!names || !names.delete(name)) return;
    }
    el.removeAttribute(attr);
}

function applyComponentAttr(el, name, value) {
    const propName = propNameFor(name);

    if (nullish(value)) {
        // Attribute removed FIRST, owner notified second: the owner's own
        // mirror then has the last word. false/null on the attribute is
        // indistinguishable from never setting it, so the real value goes to
        // the owner, or to the side channel.
        // An owner takes the value next and mirrors it itself: its
        // attributeChangedCallback must not commit (and map) null first - one
        // write, one call. A third-party owner ignores the flag.
        const owned = isOwnElementProp(el, propName);
        // A VDX owner that resolves this to what it already stores commits nothing and mirrors
        // nothing, so a removed attribute would stay removed: leave it (a defaulted string prop)
        const resolved = owned && el._resolveProp ? el._resolveProp(propName, value) : undefined;
        const stored = el.props && el.props[propName];
        if (resolved && (resolved.value === stored || (resolved.value !== resolved.value && stored !== stored))) {   // component-props.js sameRaw
            deliverToOwner(el, propName, value);
            return;
        }
        if (owned) el._suppressAttributeChange = true;
        try {
            if (owned) el.removeAttribute(attrNameFor(name, true));
            else removeConverted(el, name, attrNameFor(name, false));
        } finally {
            if (owned) el._suppressAttributeChange = false;
        }
        deliverToOwner(el, propName, value);
        return;
    }

    if (deliverToOwner(el, propName, value)) return;

    // The DOM property only for its HTML spelling (`title`, `lang`): the attribute behind a camelCase one
    // (`contentEditable`) is not the one removed here, nor the one a late-registered prop reads
    const attr = attrNameFor(name, false);
    if (attr === name && name in el) {
        if (isNonRenderable(value)) {
            el.removeAttribute(name);
            return;
        }
        el[name] = value;
        return;
    }

    // SECURITY: setAttribute lowercases `OnClick`, and the browser compiles the string
    if (typeof value === 'string' && isHandlerAttr(attr)) {
        console.warn(refusedAttrMessage(name));
    } else if (isNonRenderable(value)) {
        removeConverted(el, name, attr);
    } else {
        if (attr !== name) {
            if (!convertedWrites.has(el)) convertedWrites.set(el, new Set());
            convertedWrites.get(el).add(name);
        }
        // The number el.tabIndex would take: `true` is 1, an empty value 0
        el.setAttribute(attr, name === 'tabIndex' ? String(value | 0) : String(value));
    }
}

/** A native element: HTML semantics, property where the DOM has one. */
function applyNativeAttr(el, name, value, notHtmlElement) {
    if (name === 'value' && el.tagName === 'SELECT') {
        applySelectValue(el, value);
        return;
    }
    if (nullish(value)) {
        el.removeAttribute(name);
        if (isBooleanAttr(name, notHtmlElement) && name in el) {
            el[name] = false;
        }
        // A form control's live value does not track its value attribute, so
        // removing the attribute leaves the old text on screen and reachable
        // through el.value. Nullish means empty for HTML.
        //
        // Only clear a value this binding actually set: an uncontrolled
        // input's binding re-runs on each render of its template, and would
        // otherwise wipe whatever the user typed the next time any unrelated
        // state changed.
        if (name === 'value' && appliedFormValues.get(el)) {
            if (el.value !== '') el.value = '';
            appliedFormValues.delete(el);
        }
        return;
    }

    if (name === 'value' && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
        // Only update if different (preserve cursor position)
        if (el.value !== String(value)) {
            el.value = value;
        }
        appliedFormValues.set(el, true);
    } else if (name === 'checked' && !notHtmlElement) {
        el.checked = !!value;
    } else if (isBooleanAttr(name, notHtmlElement)) {
        writeBooleanAttr(el, name, !!value);
    } else if (name in el && !name.includes('-')) {
        // Set as property if it exists
        try {
            el[name] = isNonRenderable(value) ? '' : value;
        } catch {
            if (!isNonRenderable(value)) el.setAttribute(name, String(value));
        }
    } else if (isNonRenderable(value)) {
        el.removeAttribute(name);
    } else {
        el.setAttribute(name, value === true ? '' : String(value));
    }
}

/**
 * What a ${} in attribute position stands for: a value getter is read, a
 * when() is the branch it selects (an empty one is nothing), a contain() is
 * its render function's result - each of which may hand back another.
 */
function unwrapAttrValue(v) {
    // Only call if marked as a value getter (not an actual function value)
    if (typeof v === 'function' && v[VALUE_GETTER]) v = v();
    for (;;) {
        v = resolveWhen(v);
        if (v === EMPTY_WHEN_RESULT) return null;
        if (v && isContain(v) && v._renderFn) {
            v = v._renderFn();
            continue;
        }
        return v;
    }
}

/**
 * Resolve a dynamic prop value
 */
function resolveDynamicProp(name, def, values, component) {
    // x-model binding - read from component state
    if (def.xModel !== undefined) {
        if (component && component.state) {
            const value = getNestedValue(component.state, def.xModel);

            if (def.context === 'x-model-checked') {
                return !!value;
            } else if (def.context === 'x-model-radio') {
                if (def.radioValueDef) {
                    const rv = resolveDynamicProp('value', def.radioValueDef, values, component);
                    return !nullish(value) && !nullish(rv) && String(value) === String(rv);
                }
                return value === def.radioValue;
            }
            return value;
        }
        return (def.context === 'x-model-checked' || def.context === 'x-model-radio') ? false : '';
    }

    // Slot-based value
    if (def.slot !== undefined || def.slots !== undefined) {
        let value;

        if (def.slots) {
            // Multiple slots: interpolate the template in a SINGLE pass over
            // the original string. Sequential value.replace() calls corrupted
            // values containing '$' replacement patterns ($', $&...) and let a
            // value containing a literal marker steal a later slot's
            // substitution; the callback form with one scan has neither hole.
            value = def.template.replace(/\x00(\d+)\x00/g, (token, idx) =>
                String(unwrapAttrValue(values[Number(idx)]) ?? ''));
        } else {
            value = unwrapAttrValue(values[def.slot]);
            if (def.template) {
                // Callback form: a value containing '$' replacement patterns
                // must land verbatim
                const marker = `\x00${def.slot}\x00`;
                value = def.template.replace(marker, () => String(value ?? ''));
            }
        }

        // Context-specific handling
        if (def.context === 'url') {
            return sanitizeUrl(value) || '';
        }

        return value;
    }

    return def.value;
}

/**
 * Is this element a registered VDX component *right now*?
 *
 * Registry membership can change after a handler is bound: a lazy import() that
 * calls defineComponent() later upgrades an element that rendered as an unknown
 * tag. Anything that must match the element's real nature is therefore decided
 * at dispatch, never captured at bind time.
 */
function isComponentElement(el) {
    return !!el && el.namespaceURI !== SVG_NS &&
        componentDefinitions.has(el.localName);
}

/**
 * Resolve the value passed as the 2nd argument to an on-* handler. Custom
 * elements carry it in event.detail.value; native controls derive it from the
 * target by input type (mirrors the x-model native branches).
 */
function resolveEventValue(e, isCustomElement) {
    if (isCustomElement) {
        return (e.detail && e.detail.value !== undefined) ? e.detail.value : e.detail;
    }
    const t = e.target;
    if (!t) return undefined;
    if (t.type === 'checkbox') return t.checked;
    if (t.type === 'radio') return t.checked ? t.value : undefined;
    if (t.type === 'number' || t.type === 'range') {
        const n = t.valueAsNumber;
        return Number.isNaN(n) ? t.value : n;
    }
    if (t.type === 'file') return t.files;
    return t.value;
}

/**
 * Resolve an event handler
 */
function resolveEventHandler(eventName, def, values, component) {
    let handler = null;

    if (def.xModel !== undefined) {
        // x-model binding: create state update handler
        const propName = def.xModel;
        handler = (e) => {
            if (component && component.state) {
                let value;

                if (def.customElement) {
                    // Only honor the component's OWN change event, dispatched on
                    // the host element (target === the element carrying x-model).
                    // Native change/input events that bubble up from an inner
                    // <input> have a descendant target and no detail; letting them
                    // through would clobber the bound state to undefined. A custom
                    // element must emitChange() to drive x-model.
                    if (e.target !== e.currentTarget) return;
                    value = (e.detail && e.detail.value !== undefined) ? e.detail.value : e.detail;
                } else {
                    // Same per-input-type derivation as on-* handlers. An
                    // unchecked radio resolves to undefined - not a commit.
                    if (e.target && e.target.type === 'radio' && !e.target.checked) return;
                    value = resolveEventValue(e, false);
                }

                const before = def.customElement && getNestedValue(component.state, propName);
                setNestedValue(component.state, propName, value);
                // Marked, not written: the commit that delivers the page's value delivers
                // what was sent first (above). Only when the state changed - else no write is
                // queued to consume the mark, and it would replay at an unrelated later write.
                // The state read-back, not the raw value: an object arrives proxied at the commit.
                if (def.customElement) {
                    const sent = getNestedValue(component.state, propName);
                    if (!Object.is(before, sent)) sentUp.set(e.currentTarget, sent);
                }
            }
        };
    } else if (def.slot !== undefined) {
        handler = values[def.slot];
        // Handle VALUE_GETTER wrapper (fine-grained mode)
        // Create a wrapper that calls the getter fresh each time to get current closure
        if (typeof handler === 'function' && handler[VALUE_GETTER]) {
            const getter = handler;
            // Args-transparent: the resolved-value 2nd argument (and anything
            // else) must reach the actual handler - this wrapper silently
            // dropped it, so (e, value) worked at top level but not inside
            // nested templates or each() rows.
            handler = (e, ...rest) => {
                const actualHandler = getter();
                if (typeof actualHandler === 'function') {
                    return actualHandler(e, ...rest);
                }
            };
        }
        // Handle string method references
        if (typeof handler === 'string' && component && component[handler]) {
            handler = component[handler].bind(component);
        }
    } else if (def.handler && typeof def.handler === 'function') {
        handler = def.handler;
    } else if (def.method && component && component[def.method]) {
        handler = component[def.method].bind(component);
    }

    if (handler && typeof handler === 'function') {
        // Apply modifiers (def.modifier is the legacy single-modifier form)
        const modifiers = def.modifiers || (def.modifier ? [def.modifier] : []);
        // Modifier wrappers are args-transparent so the resolved-value 2nd
        // argument survives -prevent/-stop
        if (modifiers.includes('prevent')) {
            const orig = handler;
            handler = (e, ...rest) => { e.preventDefault(); return orig(e, ...rest); };
        }
        if (modifiers.includes('stop')) {
            const orig = handler;
            handler = (e, ...rest) => { e.stopPropagation(); return orig(e, ...rest); };
        }

        // Chain with existing handler if needed (e.g., x-model + on-change).
        // Thread the resolved value to both so a chained on-change still gets
        // (e, value) and not just (e).
        if (def._chainWith) {
            const firstHandler = resolveEventHandler(eventName, def._chainWith, values, component);
            if (firstHandler) {
                const secondHandler = handler;
                handler = (e, value) => { firstHandler(e, value); secondHandler(e, value); };
            }
        }

        // Every on-* handler receives the resolved value as its 2nd argument
        // (uniform across native + custom elements). On a custom element, a
        // native input/change bubbling from an inner control is NOT the
        // component's own change - ignore it so it can't drive a parent handler
        // or x-model. Opt back into forwarding with the `-delegate` modifier.
        if (!def.xModel) {
            const orig = handler;
            const delegate = modifiers.includes('delegate');
            const isFormEvent = eventName === 'input' || eventName === 'change';
            handler = (e) => {
                // Resolved per dispatch, not per bind: the element may have been
                // upgraded by a defineComponent() that ran after this handler was
                // attached, and a stale "native" answer hands the handler
                // e.target.value (undefined) instead of e.detail.value.
                const isComponent = isComponentElement(e.currentTarget);
                if (isComponent && !delegate && isFormEvent
                    && e.target !== e.currentTarget && !(e instanceof CustomEvent)) {
                    return;
                }
                return orig(e, resolveEventValue(e, isComponent));
            };
        }
    }

    return handler;
}

/**
 * Setup click-outside handling
 */
function setupClickOutside(el, handler, effects) {
    const documentHandler = (e) => {
        if (el.isConnected && !el.contains(e.target)) handler(e);
    };

    // Delay to avoid triggering on the opening click
    const timerId = requestAnimationFrame(() => {
        if (el.isConnected) {
            document.addEventListener('click', documentHandler, true);
        }
    });

    effects.push({
        dispose() {
            cancelAnimationFrame(timerId);
            document.removeEventListener('click', documentHandler, true);
        }
    });
}

/**
 * Get slot name from a child node
 */
function getSlotName(node) {
    if (!node.staticProps) return null;
    return node.staticProps.slot || null;
}

/**
 * Get nested value from object using dot notation
 */
function getNestedValue(obj, path) {
    if (!path || !obj) return undefined;
    if (hasDangerousKey(path)) return undefined;

    if (!path.includes('.')) return obj[path];

    const parts = path.split('.');
    let current = obj;
    for (const part of parts) {
        if (current == null) return undefined;
        current = current[part];
    }
    return current;
}

/**
 * Set nested value in object using dot notation
 */
function setNestedValue(obj, path, value) {
    if (!path || !obj) return;
    if (hasDangerousKey(path)) {
        console.warn(`[VDX Security] Blocked attempt to set dangerous property path: ${path}`);
        return;
    }

    if (!path.includes('.')) {
        obj[path] = value;
        return;
    }

    const parts = path.split('.');
    let current = obj;
    for (let i = 0; i < parts.length - 1; i++) {
        if (current[parts[i]] == null) {
            current[parts[i]] = {};
        }
        current = current[parts[i]];
    }
    current[parts[parts.length - 1]] = value;
}

/**
 * Check for dangerous prototype pollution keys
 */
function hasDangerousKey(path) {
    if (!path) return false;
    const parts = path.includes('.') ? path.split('.') : [path];
    return parts.some(part => DANGEROUS_KEYS.has(part));
}

setStaticBuilder((src) => {
    const fragment = document.createDocumentFragment();
    instantiateNode(src, [], null, fragment, [], false);
    return fragment.childNodes.length > 0 ? fragment : null;
});

// Register DOM update hooks with reactivity system
// This enables batched DOM updates: effects queue changes, commit applies them all at once
registerEffectFlushHooks(beginDeferredUpdates, commitDeferredUpdates);

// nextRender()'s synchronous commit hook is registered by component.js: it is a drain root.
