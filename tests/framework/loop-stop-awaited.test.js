/**
 * A loop that awaits nextRender() between steps is not stopped: across a yield, its nextRender() is
 * released only when a task ends with the framework quiet, so its next write starts a fresh count.
 * A loop that never lets a task end quiet is still stopped, whatever else awaits nextRender() at
 * the same time.
 */
import { describe, assert } from './test-runner.js';
import { createEffect, reactive } from '../../lib/core/reactivity.js';
import { defineComponent, Component, html, when, nextRender, onLoopStop, flushSync } from '../../lib/framework.js';

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
const watch = () => {
    const w = { stops: 0, warns: 0, esc: 0, errs: [] }, ow = console.warn, oe = console.error, h = (e) => e.preventDefault();
    console.warn = () => { w.warns++; };
    console.error = (a) => { const s = String(a); w.errs.push(s.slice(0, 80)); if (s.includes('loop stopped')) w.stops++; else if (s.includes('probably a loop')) w.esc++; };
    window.addEventListener('error', h);
    w.off = () => { console.warn = ow; console.error = oe; window.removeEventListener('error', h); };
    return w;
};
const banner = () => { const b = !!document.querySelector('[data-vdx-loop-stop]'); document.querySelector('[data-vdx-loop-stop]')?.remove(); return b; };

describe('loop stop: a loop over await nextRender() runs', function (it) {
    defineComponent('lsa-count', class extends Component {
        constructor(p) { super(p); this.state = { done: 0 }; }
        template() { return html`<b>${this.state.done}</b>`; }
    });
    it('30,000 rounds of write + await nextRender(): every round current, no stop, no banner', async () => {
        const w = watch();
        const el = document.createElement('lsa-count'); document.body.append(el); await settle();
        let wrong = 0;
        try { for (let i = 1; i <= 30000; i++) { el.state.done = i; await nextRender(); if (el.querySelector('b').textContent !== String(i)) wrong++; } await settle(); }
        finally { w.off(); el.remove(); }
        assert.deepEqual({ wrong, stops: w.stops, banner: banner(), errors: w.errs.length }, { wrong: 0, stops: 0, banner: false, errors: 0 }, w.errs.join(' | '));
    });
    let mounts = 0;
    defineComponent('lsa-dot', class extends Component { mounted() { mounts++; } template() { return html`<i>*</i>`; } });
    defineComponent('lsa-blink', class extends Component {
        constructor(p) { super(p); this.state = { on: false }; }
        template() { return html`<div>${when(this.state.on, () => html`<lsa-dot></lsa-dot>`)}</div>`; }
    });
    it('a component blinking on and off through await nextRender(), 30,000 rounds: not stopped, no banner', async () => {
        mounts = 0;
        const w = watch();
        const el = document.createElement('lsa-blink'); document.body.append(el); await settle();
        let wrong = 0;
        try { for (let i = 1; i <= 30000; i++) { el.state.on = !el.state.on; await nextRender(); if (!!el.querySelector('lsa-dot') !== el.state.on) wrong++; } await settle(); }
        finally { w.off(); el.remove(); }
        assert.deepEqual({ wrong, mounts, stops: w.stops, banner: banner() }, { wrong: 0, mounts: 15000, stops: 0, banner: false });
    });
});

// Each loop runs beside a timer that writes and awaits nextRender() every 4ms: a released waiter
// must not reset the count of a loop that never goes quiet
describe('loop stop: a nextRender() released beside a loop does not un-stop it', function (it) {
    const BOUND = 160000, MS = 25000;
    const bystander = () => {
        const o = reactive({ n: 0 }); let rounds = 0;
        const e = createEffect(() => { void o.n; });
        const id = setInterval(async () => { o.n++; await nextRender(); rounds++; }, 4);
        return { end() { clearInterval(id); e.dispose(); }, get rounds() { return rounds; } };
    };
    const run = async (start) => {
        const w = watch(); onLoopStop(() => {});
        const by = bystander(); const t0 = performance.now();
        const loop = start();
        while (w.stops === 0 && loop.rounds() < BOUND && performance.now() - t0 < MS) await new Promise(r => setTimeout(r, 20));
        const rounds = loop.rounds();
        loop.end(); by.end(); await settle(); w.off(); onLoopStop(null);
        const b = banner(); await settle();
        return { stops: w.stops, rounds, bystander: by.rounds, banner: b };
    };
    const echo = (hops) => () => {
        const s = reactive({ n: 0 }); let live = true, rounds = 0;
        const hop = (fn, k) => (k ? queueMicrotask(() => hop(fn, k - 1)) : fn());
        const e = createEffect(() => { const n = s.n; if (n && live) { rounds++; hop(() => { s.n = n + 1; }, hops); } });
        s.n = 1;
        return { rounds: () => rounds, end() { live = false; e.dispose(); } };
    };
    let hopLive = false, hopN = 0;
    defineComponent('lsa-hop', class extends Component {
        async mounted() { hopN++; await Promise.resolve(); if (!hopLive) return; const next = document.createElement('lsa-hop'); this.after(next); this.remove(); }
    });
    const selfReplacing = () => {
        hopLive = true; hopN = 0;
        const host = document.createElement('div'); document.body.append(host); host.appendChild(document.createElement('lsa-hop'));
        return { rounds: () => hopN, end() { hopLive = false; host.remove(); } };
    };
    defineComponent('lsa-cell', class extends Component { mounted() { if (this._notify) this._notify(); } template() { return html`<i></i>`; } });
    const paging = () => {
        let pg = 0, live = true; const box = document.createElement('div'); document.body.append(box);
        (async () => {
            while (live) {
                const r = Promise.withResolvers(); box.textContent = '';
                for (let i = 0; i < 5; i++) { const el = document.createElement('lsa-cell'); if (i === 4) el._notify = r.resolve; box.appendChild(el); }
                pg++; await r.promise;
            }
        })();
        return { rounds: () => pg, end() { live = false; box.remove(); } };
    };
    const rows = [
        ['an echo through one queueMicrotask hop', echo(1)],
        ['an echo through two queueMicrotask hops', echo(2)],
        ['a mounted() that awaits and replaces itself', selfReplacing],
        ['promise-driven paging (5 cells a page)', paging],
    ];
    for (const [name, start] of rows) it(`${name}, beside a write + await nextRender() timer: stopped once`, async () => {
        const got = await run(start);
        assert.ok(got.bystander > 0, 'the bystander ran');
        assert.ok(got.rounds < BOUND, `stopped before ${BOUND} rounds: ${got.rounds}`);
        assert.equal(got.stops, 1, JSON.stringify(got));
    });
});

// The quiet task end that releases an awaited loop's waiter also reset the streak, so such a loop
// logged the yield warning at every yield (59 in a 30,000-round blink). It is logged once per loop.
defineComponent('lsa-warn-dot', class extends Component { template() { return html`<i>*</i>`; } });
defineComponent('lsa-warn-blink', class extends Component {
    constructor(p) { super(p); this.state = { on: false }; }
    template() { return html`<div>${when(this.state.on, () => html`<lsa-warn-dot></lsa-warn-dot>`)}</div>`; }
});
defineComponent('lsa-warn-many', class extends Component { static props = { v: 0 }; template() { return html`<b>${this.props.v}</b>`; } });
describe('loop stop: an awaited loop logs one yield warning', function (it) {
    const yieldWarns = () => {
        const w = { warn: 0, stop: 0 }, ow = console.warn, oe = console.error, h = (e) => e.preventDefault();
        console.warn = (a) => { if (String(a).includes('continues in the next task')) w.warn++; };
        console.error = (a) => { if (String(a).includes('loop stopped')) w.stop++; };
        window.addEventListener('error', h);
        w.off = () => { console.warn = ow; console.error = oe; window.removeEventListener('error', h); };
        return w;
    };
    // 1,500 flushSync() writes in one task: one yield
    const burst = async () => {
        const el = document.createElement('lsa-warn-many'); document.body.append(el); await settle();
        const w = yieldWarns();
        for (let i = 1; i <= 1500; i++) flushSync(() => { el.v = i; });
        await nextRender(); const ok = el.textContent === '1500'; await settle(); w.off(); el.remove();
        return { warn: w.warn, ok };
    };
    const blink = async (el, n, live) => {
        let wrong = 0;
        for (let i = 1; i <= n && live.on; i++) {
            el.state.on = !el.state.on; await nextRender();
            if (!!el.querySelector('lsa-warn-dot') !== el.state.on) wrong++;
        }
        return wrong;
    };
    it('a blink of 30,000 awaited rounds logs 1; a burst after it, and another, log 1 each', async () => {
        const w = yieldWarns(); const el = document.createElement('lsa-warn-blink'); document.body.append(el); await settle();
        const wrong = await blink(el, 30000, { on: true });
        await settle(); w.off(); el.remove();
        const after = await burst(), again = await burst();
        assert.deepEqual({ warn: w.warn, stop: w.stop, wrong, after, again },
            { warn: 1, stop: 0, wrong: 0, after: { warn: 1, ok: true }, again: { warn: 1, ok: true } });
    });
    it('two awaited blinks, one after the other, log 1 each', async () => {
        const out = [];
        for (let k = 0; k < 2; k++) {
            const w = yieldWarns(); const el = document.createElement('lsa-warn-blink'); document.body.append(el); await settle();
            await blink(el, 3000, { on: true }); await settle(); w.off(); out.push(w.warn); el.remove(); await settle();
        }
        assert.deepEqual(out, [1, 1]);
    });
    // Loops a MessageChannel message apart log 1 each in the browser. Under node a loop started from setImmediate
    // before the idle timer shares the last one's warning (BACKLOG)
    it('four awaited loops a MessageChannel message apart log 1 each', async () => {
        const gap = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
        const w = yieldWarns(); const el = document.createElement('lsa-warn-blink'); document.body.append(el); await settle();
        for (let k = 0; k < 4; k++) { await blink(el, 1001, { on: true }); await gap(); }
        await settle(); w.off(); el.remove();
        assert.deepEqual({ warn: w.warn, stop: w.stop }, { warn: 4, stop: 0 });
    });
    // The cost of the latch, pinned: a yield elsewhere WHILE an awaited loop runs logs nothing more
    it('a burst while an awaited blink is running adds no warning (known)', async () => {
        const w = yieldWarns(); const el = document.createElement('lsa-warn-blink'); document.body.append(el); await settle();
        const live = { on: true }; const p = blink(el, 1e9, live);
        await new Promise(r => setTimeout(r, 1500));
        const el2 = document.createElement('lsa-warn-many'); document.body.append(el2);
        await new Promise(r => setTimeout(r, 50));
        for (let i = 1; i <= 1500; i++) flushSync(() => { el2.v = i; });
        await new Promise(r => setTimeout(r, 1500));
        live.on = false; await p; await settle(); w.off();
        const landed = el2.textContent === '1500'; el.remove(); el2.remove();
        assert.deepEqual({ warn: w.warn, landed, stop: w.stop }, { warn: 1, landed: true, stop: 0 });
    });
});
