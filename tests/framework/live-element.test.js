/**
 * The live-element rule (round 2026-12-08-circuit-breaker-impl-r1, owner OC1 and OC2): a prop change
 * is admitted only to a live element (`_isMounted && isConnected`) and delivered only to a live
 * element; a change refused at admission drops that prop's queued calls; a loop stop drops what was
 * queued before it (r4-pair Q1). Astra R1 #2 and #3. Generated cells: who detaches (self, an
 * ancestor), when the write lands (before the detach, inside its disconnect callback, after),
 * mount pending or done, stop or none, reattach, and an earlier queued write of the same prop.
 *
 * - "self inside" is the component's own unmounted(), which runs only after a completed mount.
 * - The batch cells drive a commit batch through the private _beginPropBatch/_endPropBatch pair,
 *   as the renderer opens it: no public route runs user code inside one element's batch.
 * - Keyed cells are mount done only: the host's first flushSync() runs the rows' mounted().
 */
import { describe, assert } from './test-runner.js';
import { getStopEpoch } from '../../lib/core/loop-breaker.js';
import { usesMoveBefore } from '../../lib/core/dom-move.js';
import { stopNow } from './loop-helpers.js';
import { defineComponent, html, Component, flushSync, each } from '../../lib/framework.js';

const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
/** counts the loop-stop lines while it is open */
function capture() {
    const lines = [], oe = console.error, on = (e) => { lines.push('onerror: ' + e.message); e.preventDefault(); };
    console.error = (...a) => { lines.push(String(a[0])); };
    window.addEventListener('error', on);
    return { stop() { console.error = oe; window.removeEventListener('error', on); return lines.filter(l => !l.startsWith('onerror') && /loop stopped/.test(l)).length; } };
}
/** a stop, now, at this point of the cell */
const stop = stopNow;
let n = 0;
function make(cell) {
    const id = ++n, seen = [], mountedSaw = [];
    const pt = 'le-p-' + id, ct = 'le-c-' + id;
    customElements.define(pt, class extends HTMLElement { disconnectedCallback() { if (cell.hook === 'ancestor') cell.inside(); } });
    defineComponent(ct, class extends Component {
        static props = { v: 0, a: 0, b: 0 };
        mounted() { mountedSaw.push(this.props.v); }
        unmounted() { if (cell.hook === 'self') cell.inside(); }
        propsChanged(k, v) { seen.push([k, v, this.isConnected]); if (cell.onChange) cell.onChange(this, k); }
        template() { return html`<i></i>`; }
    });
    const p = document.createElement(pt), c = document.createElement(ct);
    document.body.append(p); p.append(c);
    return { p, c, seen, mountedSaw };
}

const CELLS = [];
for (const who of ['self', 'ancestor']) for (const when of ['before', 'inside', 'after'])
    for (const mount of ['pending', 'done']) for (const st of [false, true]) for (const re of ['none', 'same', 'next']) for (const prior of [false, true]) {
        if (who === 'self' && when === 'inside' && mount === 'pending') continue;
        CELLS.push({ path: 'direct', who, when, mount, stop: st, re, prior });
    }
for (const mount of ['pending', 'done']) for (const st of [false, true]) for (const re of ['none', 'detach', 'same'])
    CELLS.push({ path: 'batch', who: 'self', when: 'in-batch', mount, stop: st, re });

// The oracle: admitted iff live at the write; admitted with the mount done -> delivered at once;
// admitted with it pending -> after the next mounted(), unless a stop came between; a refused
// write drops the prop's queued calls. A batch is admitted at its end, under the epoch captured
// when it opened; one that spans a re-append with no stop is delivered after the new mounted() (OC2).
function expected(cell) {
    if (cell.path === 'batch') {
        if (cell.stop || cell.re === 'detach') return [];
        return [['v', 5, true]];
    }
    const admitted = cell.when === 'before';
    if (cell.mount === 'done') return [...(cell.prior ? [['v', 1, true]] : []), ...(admitted ? [['v', 5, true]] : [])];
    if (!admitted || cell.stop || cell.re === 'none') return [];
    return [...(cell.prior ? [['v', 1, true]] : []), ['v', 5, true]];
}
const name = (c) => `${c.path} ${c.who} ${c.when} mount=${c.mount} stop=${c.stop ? 'y' : 'n'} re=${c.re}${c.prior ? ' prior' : ''}`;

// keyed move: one row component and one host for every keyed cell, configured through kcell
let kcell = null;
defineComponent('le-kr', class extends Component {
    static props = { k: '', v: 0 };
    mounted() { if (kcell && this.props.k === 'a') kcell.mountedSaw.push(this.props.v); }
    unmounted() { if (kcell && kcell.when === 'inside' && this.props.k === 'a' && !kcell.fired) { kcell.fired = true; this.v = 5; } }
    propsChanged(p, v) { if (kcell && p === 'v' && this.props.k === 'a') kcell.seen.push([p, v, this.isConnected]); }
    template() { return html`<i></i>`; }
});
defineComponent('le-kh', class extends Component {
    constructor(p) { super(p); this.state = { items: ['a', 'b', 'c'] }; }
    template() { return html`<div>${each(this.state.items, it => html`<div class="r"><le-kr k="${it}"></le-kr></div>`, it => it)}</div>`; }
});

describe('live-element rule', it => {
    for (const cell of CELLS) it(name(cell), async () => {
        const k = capture();
        let el;
        const write = () => { el.c.v = 5; if (cell.stop) stop(); };
        cell.inside = () => { if (cell.when === 'inside' && !cell.fired) { cell.fired = true; write(); } };
        cell.hook = cell.when === 'inside' ? cell.who : null;
        el = make(cell);
        if (cell.mount === 'done') await settle();
        const { p, c } = el;
        if (cell.prior) c.v = 1;
        if (cell.path === 'batch') {
            const began = c._beginPropBatch(); const epoch = getStopEpoch();
            c.v = 5; if (cell.stop) stop();
            if (cell.re !== 'none') c.remove();
            if (cell.re === 'same') document.body.append(c);
            if (began) c._endPropBatch(epoch);
        } else {
            if (cell.when === 'before') write();
            if (cell.who === 'self') c.remove(); else p.remove();
            if (cell.when === 'after') write();
            if (cell.re === 'same') document.body.append(c);
            if (cell.re === 'next') { await new Promise(r => setTimeout(r, 0)); document.body.append(c); }
        }
        await settle();
        const stops = k.stop();
        const got = el.seen.filter(s => s[0] === 'v');
        cell.hook = null; c.remove(); p.remove(); await settle();
        const actual = { got, v: c.props.v, stops };
        const want = { got: expected(cell), v: 5, stops: cell.stop ? 1 : 0 };
        // OC2: mounted() reads the batch's value first, then propsChanged tells it again
        if (cell.path === 'batch' && cell.re === 'same' && !cell.stop) {
            actual.mountedSaw = el.mountedSaw;
            want.mountedSaw = cell.mount === 'done' ? [0, 5] : [5];
        }
        assert.deepEqual(actual, want);
    });
    for (const who of ['self', 'ancestor']) it('break: the handler of a detaches via ' + who + '; b is not delivered', async () => {
        let el;
        const cell = { onChange: (c, k) => { if (k === 'a') (who === 'self' ? c : el.p).remove(); } };
        el = make(cell); await settle();
        el.c.setProps({ a: 1, b: 2 });
        await settle();
        assert.deepEqual(el.seen, [['a', 1, true]]);
    });
    // "inside" with a stop has no cell: unmounted() runs inside the reorder's flushSync(), where the
    // stop's nested flushEffects() does nothing, so it would repeat the no-stop cell
    for (const [when, st] of [['before', false], ['before', true], ['inside', false]]) {
        it(`keyed ${when} stop=${st ? 'y' : 'n'}`, async () => {
            const k = capture();
            kcell = { when, seen: [], mountedSaw: [], fired: false };
            const h = document.createElement('le-kh'); document.body.append(h);
            flushSync(() => {});
            await settle();
            const a = h.querySelector('le-kr[k="a"]');
            if (when === 'before') { a.v = 5; if (st) stop(); }
            flushSync(() => { h.state.items = ['b', 'c', 'a']; });
            await settle();
            const stops = k.stop();
            const seen = kcell.seen.slice();
            kcell = null; h.remove(); await settle();
            // with moveBefore a keyed move runs no unmounted(), so "inside" makes no write
            const wrote = when === 'before' || !usesMoveBefore();
            assert.deepEqual({ seen, v: a.props.v, stops },
                { seen: when === 'before' ? [['v', 5, true]] : [], v: wrote ? 5 : 0, stops: st ? 1 : 0 });
        });
    }
});
