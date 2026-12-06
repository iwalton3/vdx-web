/**
 * The loop stop: loud, page-wide, never a renderError(); no legitimate work trips it. Work past
 * 1,000 passes (or 1 s) in one task yields to the next task; a loop is stopped at 50,000 passes
 * without the framework once going quiet (or at the depth cap), on a later task, and the error goes
 * on a timer, never to a caller. No repair. lib/core/loop-breaker.js.
 * Rows about what a stop does at a precise point make it with stopNow() (loop-helpers.js); rows
 * about whether a loop shape is stopped run a real, zero-cost loop.
 */

import { describe, assert } from './test-runner.js';
import { createEffect, reactive, withoutTracking, flushEffects, computed } from '../../lib/core/reactivity.js';
import { getRunDepth } from '../../lib/core/loop-breaker.js';
import { defineComponent, html, Component, flushSync, flushRenders, when, each, nextRender, onLoopStop } from '../../lib/framework.js';
import { afterCommit } from '../../lib/core/template-renderer.js';
import { stopNow } from './loop-helpers.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
// what a stop reports: a console.error line and an Error on a timer
const watch = () => {
    const lines = [], errs = [], oe = console.error;
    console.error = (...a) => { lines.push(String(a[0])); };
    const h = (e) => { errs.push(String(e.error ? e.error.message : e.message)); e.preventDefault(); };
    window.addEventListener('error', h);
    return { lines, errs, off: () => { console.error = oe; window.removeEventListener('error', h); } };
};
const stops = (w) => w.lines.filter(l => l.includes('loop stopped')).length;

describe('loop stop', function (it) {
    it('a loop through deliveries that hops microtasks is stopped, loudly', async () => {
        // each round connects a new component and writes its prop; its propsChanged re-triggers
        // the effect
        const GUARD = 1e5, s = reactive({ n: 0 }), host = document.createElement('div');
        document.body.appendChild(host);
        let calls = 0;
        defineComponent('ls-loop', class extends Component {
            static props = { v: 0 };
            propsChanged() { if (++calls < GUARD) s.n++; }
        });
        const w = watch();
        const dispose = createEffect(() => {
            if (s.n) withoutTracking(() => { const c = document.createElement('ls-loop'); host.appendChild(c); c.v = 1; });
        }).dispose;
        const t0 = performance.now();
        s.n = 1;
        while (performance.now() - t0 < 8000 && calls < GUARD && !stops(w)) await new Promise(r => setTimeout(r, 50));
        const ms = performance.now() - t0, n = calls;
        await settle(); w.off(); dispose(); host.remove();
        assert.ok(n < GUARD, `stopped by the framework, not the guard (${n} calls)`);
        assert.ok(ms < 3000, `bounded (${Math.round(ms)}ms)`);
        assert.equal(stops(w), 1, 'one console.error line');
        assert.ok(w.errs.some(e => e.includes('loop stopped')), 'and an Error on a timer: ' + w.errs.join(' | '));
    });

    // The stop calls no renderError(), its own or an ancestor's, and disposes nothing (r4-pair)
    it('a render that loops: one stop, neither its own nor its ancestor\'s renderError() is called, the message shows; after a turn a write re-renders it', async () => {
        defineComponent('ls-self', class extends Component {
            constructor(p) { super(p); this.state = { go: false, n: 0 }; }
            template() { if (this.state.go) this.state.n = this.state.n + 1; return html`<b>${this.state.n}</b>`; }
            renderError() { return html`<i class="own">own</i>`; }
        });
        defineComponent('ls-self-anc', class extends Component {
            template() { return html`<ls-self></ls-self>`; }
            renderError(e) { return html`<i class="fallback">${e.message}</i>`; }
        });
        const el = document.createElement('ls-self-anc'); document.body.appendChild(el);
        await settle();
        const w = watch(), c = el.querySelector('ls-self');
        c.state.go = true;
        const t0 = performance.now();
        while (performance.now() - t0 < 5000 && !stops(w)) await new Promise(r => setTimeout(r, 50));
        const ms = performance.now() - t0;
        await settle();
        c.state.go = false; c.state.n = -7;
        await settle(); w.off();
        const got = { fallback: !!el.querySelector('.fallback'), own: !!el.querySelector('.own'),
            rendered: c.textContent, stops: stops(w), shown: document.querySelectorAll('[data-vdx-loop-stop]').length };
        el.remove();
        assert.deepEqual(got, { fallback: false, own: false, rendered: '-7', stops: 1, shown: 1 }, JSON.stringify(got));
        assert.ok(ms < 3000, `bounded (${Math.round(ms)}ms)`);
    });

    it('an ancestor\'s renderError() is not called; the line names the loop\'s kind and no component', async () => {
        defineComponent('ls-anc-child', class extends Component {
            constructor(p) { super(p); this.state = { go: false, n: 0 }; }
            template() { if (this.state.go) this.state.n = this.state.n + 1; return html`<b>${this.state.n}</b>`; }
        });
        defineComponent('ls-anc-mid', class extends Component {
            template() { return html`<ls-anc-child></ls-anc-child>`; }
        });
        defineComponent('ls-anc', class extends Component {
            template() { return html`<div><ls-anc-mid></ls-anc-mid></div>`; }
            renderError(e) { return html`<i class="fallback">${e.message}</i>`; }
        });
        const el = document.createElement('ls-anc'); document.body.appendChild(el);
        await settle();
        const w = watch();
        el.querySelector('ls-anc-child').state.go = true;
        const t0 = performance.now();
        while (performance.now() - t0 < 5000 && !stops(w)) await new Promise(r => setTimeout(r, 50));
        await settle(); w.off();
        const line = w.lines.find(l => l.includes('loop stopped')) || '';
        const got = { fallback: !!el.querySelector('.fallback'), kind: line.includes('(the effect flush last)'), tagged: / At </.test(line) };
        el.remove();
        assert.deepEqual(got, { fallback: false, kind: true, tagged: false }, JSON.stringify(got) + ' ' + line);
    });

    // An echo between a parent and its child: one stop, charged to whichever count trips first;
    // neither renderError() is called
    let echoOn = false, echoCalls = 0;
    defineComponent('ls-echo-c', class extends Component {
        static props = { n: 0 };
        propsChanged() { if (echoOn && ++echoCalls < 2e6) this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('ls-echo', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        bump() { this.state.n = this.state.n === 1 ? 2 : 1; }
        template() { return html`<ls-echo-c n="${this.state.n}" on-bump="bump"></ls-echo-c>`; }
        renderError(e) { return html`<i class="own">${e.message}</i>`; }
    });
    defineComponent('ls-echo-o', class extends Component {
        template() { return html`<ls-echo></ls-echo>`; }
        renderError(e) { return html`<i class="fallback">${e.message}</i>`; }
    });
    const echoRound = async (tag) => {
        const el = document.createElement(tag); document.body.appendChild(el);
        await settle();
        const w = watch(); echoOn = true; echoCalls = 0;
        (tag === 'ls-echo' ? el : el.querySelector('ls-echo')).state.n = 1;
        const t0 = performance.now();
        while (performance.now() - t0 < 5000 && !stops(w)) await new Promise(r => setTimeout(r, 50));
        echoOn = false; await settle(); await settle(); w.off();
        const got = el.querySelector('.fallback') ? 'outer' : el.querySelector('.own') ? 'own' : 'none';
        el.remove(); await settle();
        return { got, stops: stops(w), thrown: w.errs.some(m => m.includes('loop stopped')), shown: document.querySelectorAll('[data-vdx-loop-stop]').length };
    };
    it('an echo between a parent and its child: one stop, logged and thrown on a timer, the message shows, neither renderError() called', async () => {
        const results = [];
        for (let round = 0; round < 3; round++) results.push(await echoRound('ls-echo-o'));
        const want = { got: 'none', stops: 1, thrown: true, shown: 1 };
        assert.deepEqual(results, [want, want, want], JSON.stringify(results));
    });

    // never thrown to a flushSync() caller: the stop goes on a timer
    it('flushSync() does not throw the stop to its caller: an endless chain of mounted() hooks', async () => {
        const GUARD = 5000, host = document.createElement('div');
        document.body.appendChild(host);
        let mounts = 0, threw = null;
        defineComponent('ls-chain', class extends Component {
            mounted() { if (++mounts < GUARD) host.appendChild(document.createElement('ls-chain')); }
        });
        const w = watch();
        try { flushSync(() => { host.appendChild(document.createElement('ls-chain')); }); } catch (e) { threw = e; }
        const t0 = performance.now();
        while (performance.now() - t0 < 3000 && !stops(w)) await new Promise(r => setTimeout(r, 10));
        await settle(); w.off(); host.remove();
        assert.ok(mounts < GUARD, `stopped by the framework (${mounts} mounts)`);
        assert.equal(threw, null, 'thrown to the caller: ' + (threw && threw.message));
        assert.deepEqual([stops(w), w.errs.filter(e => e.includes('loop stopped')).length], [1, 1]);
    });

    it('finite work is not stopped: a 75-link chain of mounts and deliveries completes (Astra r3 finite)', async () => {
        const s = reactive({}), host = document.createElement('div');
        document.body.appendChild(host);
        let created = 0, mounted = 0, changed = 0;
        defineComponent('ls-fin', class extends Component {
            static props = { v: 0 };
            mounted() { mounted++; if (this._i < 74) s['open' + (this._i + 1)] = 1; }
            propsChanged() { changed++; }
        });
        const disposers = [];
        for (let i = 0; i < 75; i++) {
            s['open' + i] = 0;
            disposers.push(createEffect(() => {
                if (s['open' + i]) withoutTracking(() => {
                    const c = document.createElement('ls-fin'); c._i = i; created++;
                    host.appendChild(c); c.v = 1;
                });
            }).dispose);
        }
        const w = watch();
        try { flushSync(() => { s.open0 = 1; }); } catch (e) { w.errs.push('sync:' + e.message); }
        await settle(); w.off(); disposers.forEach(d => d()); host.remove();
        assert.equal(`${created} ${mounted} ${changed}`, '75 75 75');
        assert.equal(w.lines.length + w.errs.length, 0, 'nothing reported: ' + w.lines.concat(w.errs).join(' | '));
    });

    // it yields at 1,000 jobs: flushSync() returns with the rest held, nextRender() waits for it
    it('finite work is not stopped: a 1100-link chain under flushSync completes across a yield', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        let mounts = 0;
        defineComponent('ls-long', class extends Component {
            mounted() { if (++mounts < 1100) host.appendChild(document.createElement('ls-long')); }
        });
        const w = watch();
        flushSync(() => { host.appendChild(document.createElement('ls-long')); });
        const atReturn = mounts;
        await nextRender(); const atRender = mounts;
        await settle(); w.off(); host.remove();
        assert.deepEqual({ atRender, stops: stops(w) }, { atRender: 1100, stops: 0 }, `at flushSync's return ${atReturn}`);
    });

    it('a turn for the browser ends the count: 300 rounds, one a macrotask, for over a second', async () => {
        const s = reactive({ n: 0 });
        let renders = 0;
        defineComponent('ls-tick', class extends Component {
            template() { renders++; return html`<b>${s.n}</b>`; }
        });
        const el = document.createElement('ls-tick'); document.body.appendChild(el);
        await settle();
        const w = watch(), t0 = performance.now();
        for (let i = 0; i < 300; i++) { s.n++; busy(1); await new Promise(r => setTimeout(r, 0)); }
        const ms = performance.now() - t0;
        await settle(); w.off(); el.remove();
        assert.ok(ms > 1000, `ran over a second (${Math.round(ms)}ms)`);
        assert.equal(stops(w), 0, 'not stopped');
        assert.ok(renders > 300, `every round rendered (${renders})`);
    });
});

// Round loop-stop-r4 (triage/2026-12-06-loop-stop-r4/plan.md): each row names its item
describe('loop stop: round r4', function (it) {
    it('C13: an effect dropped by a stop does not carry the loop\'s depth into a later task', async () => {
        const s = reactive({ bad: 0, good: 0 }); let seen = 0;
        const a = createEffect(() => { seen = s.good; });
        const b = createEffect(() => {
            if (!s.bad) return;
            s.bad++;
            if (s.bad === 151) { s.good = 1; busy(1050); }
        });
        const w = watch();
        try { flushSync(() => { s.bad = 1; }); } catch (e) { /* the stop */ }
        await settle();
        let later = null;
        try { flushSync(() => { s.good = 2; }); } catch (e) { later = e.message; }
        await settle(); w.off(); a.dispose(); b.dispose();
        assert.deepEqual({ seen, later, stops: stops(w) }, { seen: 2, later: null, stops: 1 });
    });
    // Guard (break: the depth path's slow check from depth 1 stops it): a template-nested tree is
    // width, not depth - every level's mounted() queues at the render's depth + 1
    for (const sync of [false, true]) it(`D1 guard: a 35-level template-nested tree, 90ms per mounted(), is not a chain (${sync ? 'flushSync' : 'microtasks'})`, async () => {
        let n = 0; const tag = 'ls-deep' + (sync ? 's' : 'm');
        defineComponent(tag, class extends Component {
            static props = { d: 0 };
            mounted() { n++; busy(90); }
            template() { return this.props.d < 34 ? (sync ? html`<ls-deeps d="${this.props.d + 1}"></ls-deeps>` : html`<ls-deepm d="${this.props.d + 1}"></ls-deepm>`) : html`<i></i>`; }
        });
        const w = watch(), el = document.createElement(tag);
        try { if (sync) flushSync(() => document.body.appendChild(el)); else document.body.appendChild(el); } catch (err) { /* asserted below */ }
        await settle(); w.off(); el.remove(); await settle();
        assert.deepEqual({ n, stops: stops(w) }, { n: 35, stops: 0 });
    });
    // Guard (break: the slow check stops at run 20): finite slow work below 40 rounds is not a loop
    it('D1 guard: 30 renders of one component at 60ms each in one task are not stopped', async () => {
        defineComponent('ls-slow30', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { if (this.state.n) busy(60); return html`<b>${this.state.n}</b>`; }
        });
        const el = document.createElement('ls-slow30'); document.body.appendChild(el); await settle();
        const w = watch();
        try { for (let i = 0; i < 30; i++) flushSync(() => { el.state.n++; }); } catch (err) { /* asserted below */ }
        await settle(); w.off(); const shown = el.textContent; el.remove(); await settle();
        assert.deepEqual({ shown, stops: stops(w) }, { shown: '30', stops: 0 });
    });
    // A component that updated once during a stopped continuation chain renders on
    it('a continuation-chain stop names no component; a bystander updated once during the chain still renders', async () => {
        const s = reactive({ n: 0 }); let links = 0;
        defineComponent('ls-badge2', class extends Component { template() { return html`<i>${s.n}</i>`; } });
        const badge = document.createElement('ls-badge2'); document.body.appendChild(badge); await settle();
        for (let i = 0; i < 25; i++) { s.n++; flushEffects(); }
        const w = watch();
        try {
            onLoopStop(() => {});
            function repeat() { if (++links === 30) { s.n++; flushEffects(); } if (links === 40) { stopNow(); return; } if (links < 300) afterCommit(repeat); }
            afterCommit(repeat); flushSync(() => {});
            await settle(); s.n = -1; await settle();
        } finally { w.off(); onLoopStop(null); }
        const got = { shown: badge.textContent, stops: stops(w), tagged: w.lines.some(l => l.includes('<ls-badge2>')) };
        badge.remove();
        assert.deepEqual(got, { shown: '-1', stops: 1, tagged: false }, JSON.stringify(got));
    });
    // D6: where scheduler.postTask exists, each queued app task is a turn (bundled Chromium has it)
    it('D6: 120 queued port messages, 11ms and one effect update each, are not a loop', async () => {
        const s = reactive({ n: 0 });
        const e = createEffect(() => { void s.n; });
        const w = watch();
        await new Promise(resolve => {
            const ch = new MessageChannel(); let ev = 0;
            ch.port1.onmessage = () => { ev++; s.n++; busy(11); if (ev === 120) { ch.port1.close(); resolve(); } };
            for (let i = 0; i < 120; i++) ch.port2.postMessage(i);
        });
        await settle(); w.off(); e.dispose();
        assert.equal(stops(w), 0);
    });
    // C10 (O5): a stop ends the work already taken - the rest of a commit pass's component writes,
    // of an effect batch, of a propsChanged batch, of a replay. stopNow() makes the stop at the
    // point the row names
    it('C10: a sibling later in the same commit pass gets no propsChanged after a stop', async () => {
        const s = reactive({ a: 0, b: 0 }); let guard = false; const calls = [];
        defineComponent('ls-sib-a', class extends Component { static props = { v: 0 }; propsChanged() { if (guard) { stopNow(); calls.push('stop'); } } });
        defineComponent('ls-sib-b', class extends Component { static props = { v: 0 }; propsChanged() { if (guard) calls.push('delivered'); } });
        defineComponent('ls-sib-p', class extends Component { template() { return html`<ls-sib-a v="${s.a}"></ls-sib-a><ls-sib-b v="${s.b}"></ls-sib-b>`; } });
        const p = document.createElement('ls-sib-p'); document.body.appendChild(p); await settle();
        const w = watch(); guard = true;
        flushSync(() => { s.a = 1; s.b = 1; });
        await settle(); w.off(); p.remove(); await settle();
        assert.deepEqual(calls, ['stop']);
    });
    // C-F8 (owner: "Drop at the stop"): a write after the stop to a sibling whose write waits in the
    // stopped pass does not carry that dropped write into a new pass. The later write is x-model's,
    // whose binding re-runs on its own key only: a page re-render would write `old` afresh
    it('C-F8: a post-stop write to a sibling does not deliver its write the stop dropped', async () => {
        let guard = false, p = null; const calls = [];
        defineComponent('ls-f8-k', class extends Component {
            static props = { v: 0 };
            propsChanged() { if (!guard) return; stopNow(); calls.push('stop'); p.state.fresh = 2; flushEffects(); }
        });
        defineComponent('ls-f8-c', class extends Component { static props = { old: 0, value: 0 }; propsChanged(k, v) { if (guard) calls.push(k + '=' + v); } });
        defineComponent('ls-f8-p', class extends Component {
            constructor(q) { super(q); this.state = { kick: 0, old: 0, fresh: 0 }; }
            template() { return html`<ls-f8-k v="${this.state.kick}"></ls-f8-k><ls-f8-c old="${this.state.old}" x-model="fresh"></ls-f8-c>`; }
        });
        p = document.createElement('ls-f8-p'); document.body.appendChild(p); await settle();
        const w = watch(); guard = true;
        flushSync(() => { p.state.kick = 1; p.state.old = 1; });
        await settle(); guard = false; w.off();
        const got = { calls, old: p.querySelector('ls-f8-c').props.old }; p.remove(); await settle();
        assert.deepEqual(got, { calls: ['stop', 'value=2'], old: 0 }, JSON.stringify(got));
    });
    it('C10: the second propsChanged of one batch does not run after a stop in the first', async () => {
        const s = reactive({ a: 0, b: 0 }); let guard = false; const calls = [];
        defineComponent('ls-bat-c', class extends Component {
            static props = { v: 0, w: 0 };
            propsChanged(name) { if (name === 'v' && guard) { { stopNow(); calls.push('stop'); } } else if (name === 'w' && guard) calls.push('w'); }
        });
        defineComponent('ls-bat-p', class extends Component { template() { return html`<ls-bat-c v="${s.a}" w="${s.b}"></ls-bat-c>`; } });
        const p = document.createElement('ls-bat-p'); document.body.appendChild(p); await settle();
        const w = watch(); guard = true;
        flushSync(() => { s.a = 1; s.b = 1; });
        await settle(); w.off(); p.remove(); await settle();
        assert.deepEqual(calls, ['stop']);
    });
    it('C10: a render later in the same effect batch does not run after a stop', async () => {
        const s = reactive({ a: 0, b: 0 }); const calls = []; let guard = false;
        const e = createEffect(() => { void s.a; if (guard) { { stopNow(); calls.push('stop'); } } });
        defineComponent('ls-arb-r', class extends Component { template() { void s.b; if (guard) calls.push('render B'); return html`<i></i>`; } });
        const c = document.createElement('ls-arb-r'); document.body.appendChild(c); await settle();
        const w = watch(); guard = true;
        flushSync(() => { s.a = 1; s.b = 1; });
        await settle(); w.off(); e.dispose(); c.remove(); await settle();
        assert.deepEqual(calls, ['stop']);
    });
    it('C10: an effect later in the same batch does not run after a stop', async () => {
        const s = reactive({ a: 0, b: 0 }); const calls = []; let guard = false;
        const e1 = createEffect(() => { void s.a; if (guard) { { stopNow(); calls.push('stop'); } } });
        const e2 = createEffect(() => { void s.b; if (guard) calls.push('B ran'); });
        await settle();
        const w = watch(); guard = true;
        flushSync(() => { s.a = 1; s.b = 1; });
        await settle(); w.off(); e1.dispose(); e2.dispose();
        assert.deepEqual(calls, ['stop']);
    });
    // Guard (break: a plain `break` at the pass loop drops it): the native write after the stopped
    // component in the same pass still applies, as dropPendingDOMUpdates keeps native writes
    it('C10 guard: a native write later in the same pass still applies after a stop', async () => {
        const s = reactive({ a: 0, t: 'x' }); let guard = false; const calls = [];
        defineComponent('ls-nat-c', class extends Component { static props = { v: 0 }; propsChanged() { if (guard) { stopNow(); calls.push('stop'); } } });
        defineComponent('ls-nat-p', class extends Component { template() { return html`<ls-nat-c v="${s.a}"></ls-nat-c><span class="n" title="${s.t}"></span>`; } });
        const p = document.createElement('ls-nat-p'); document.body.appendChild(p); await settle();
        const w = watch(); guard = true;
        flushSync(() => { s.a = 1; s.t = 'y'; });
        await settle(); w.off(); const title = p.querySelector('.n').title; p.remove(); await settle();
        assert.deepEqual({ calls, title }, { calls: ['stop'], title: 'y' });
    });
    // The replay (variant A) obeys the stop: its epoch is taken when the mount job starts, so a
    // stop inside mounted() ends it
    it('C10: a stop inside mounted() ends the replay of its early writes (script and parent render)', async () => {
        const calls = []; let guard = false;
        defineComponent('ls-rep-c', class extends Component {
            static props = { a: 0, v: 0 };
            mounted() { calls.push('mounted ' + this.props.a + ' ' + this.props.v); if (guard) { stopNow(); calls.push('stop'); } }
            propsChanged(k) { calls.push('changed ' + k); }
            template() { return html`<i></i>`; }
        });
        // its handler runs in the commit that creates ls-rep-c: a script write, then a state write
        // the next pass delivers - both before ls-rep-c's mounted()
        defineComponent('ls-rep-k', class extends Component {
            static props = { n: 0 };
            propsChanged() { const h = this.parentElement; h.querySelector('ls-rep-c').a = 1; h.state.x = 1; }
            template() { return html`<i></i>`; }
        });
        defineComponent('ls-rep-h', class extends Component {
            constructor(p) { super(p); this.state = { open: false, k: 0, x: 0 }; }
            template() { return html`<ls-rep-k n="${this.state.k}"></ls-rep-k>${when(this.state.open, () => html`<ls-rep-c v="${this.state.x}"></ls-rep-c>`)}`; }
        });
        const h = document.createElement('ls-rep-h'); document.body.appendChild(h); await settle();
        const w = watch(); guard = true;
        h.state.open = true; h.state.k = 1;
        await settle(); w.off(); guard = false; h.remove(); await settle();
        assert.deepEqual({ calls, stops: stops(w) }, { calls: ['mounted 1 1', 'stop'], stops: 1 });
    });
    // The documented drop (decision 18; each queued change carries its stop epoch): the values stay, their
    // propsChanged calls go; the next connect runs mounted() only
    it('C10: a mount retired by a stop: its queued prop writes are dropped with the rest', async () => {
        const calls = []; let guard = false;
        defineComponent('ls-ret-c', class extends Component {
            static props = { a: 0, v: 0 };
            mounted() { calls.push('mounted ' + this.props.a + ' ' + this.props.v); }
            propsChanged(k) { calls.push('changed ' + k); }
            template() { return html`<i></i>`; }
        });
        defineComponent('ls-ret-h', class extends Component {
            constructor(p) { super(p); this.state = { x: 0 }; }
            template() { return html`<ls-ret-c v="${this.state.x}"></ls-ret-c>`; }
        });
        defineComponent('ls-ret-trip', class extends Component {
            // the writes queued so far are applied (stored, their propsChanged queued), then the stop
            mounted() { if (guard) { flushRenders(); stopNow(); calls.push('stop'); } }
            template() { return html`<i></i>`; }
        });
        const w = watch(); guard = true;
        const trip = document.createElement('ls-ret-trip'), h = document.createElement('ls-ret-h');
        document.body.append(trip, h);
        const c = h.querySelector('ls-ret-c'); c.a = 1; h.state.x = 1;
        await settle(); guard = false;
        document.body.appendChild(c); await settle(); w.off();
        trip.remove(); h.remove(); c.remove(); await settle();
        assert.deepEqual({ calls, stops: stops(w) }, { calls: ['stop', 'mounted 1 1'], stops: 1 });
    });
    // The docs' recipe (reactivity.md, "Doing a lot of rendering in one task") yields by time, so
    // the slow-loop clock never sees 40 of its rows in one window (D1, collision 9)
    it('D1 guard: the docs\' recipe - 200 rows at 20ms, a turn every half second - is not stopped', async () => {
        defineComponent('ls-recipe', class extends Component {
            constructor(p) { super(p); this.state = { probe: 0 }; }
            template() { if (this.state.probe) busy(20); return html`<b ref="probe">${this.state.probe}</b>`; }
        });
        const el = document.createElement('ls-recipe'); document.body.appendChild(el); await settle();
        const w = watch(), heights = [];
        try {
            let last = performance.now();
            for (let i = 1; i <= 200; i++) {
                flushSync(() => { el.state.probe = i; });
                heights.push(el.refs.probe.offsetHeight);
                if (performance.now() - last > 500) { await new Promise(r => setTimeout(r)); last = performance.now(); }
            }
        } catch (err) { /* asserted below */ }
        await settle(); w.off(); const shown = el.textContent; el.remove(); await settle();
        assert.deepEqual({ rows: heights.length, shown, stops: stops(w) }, { rows: 200, shown: '200', stops: 0 });
    });
    // T4 (r4-pair E2): nothing is disposed, so the cleanup never runs; the trip's clear of the
    // pending effects is what ends it (break: drop that clear - the run count grows across the waits)
    it('T4: an effect loop whose cleanup would start a fresh one: one stop, no cleanup, nothing re-queued', async () => {
        const GUARD = 5;
        let generations = 0, calls = 0, runs = 0;
        const w = watch();
        onLoopStop(() => { calls++; });
        let fx;
        function start() {
            if (++generations > GUARD) return;
            const s = reactive({ n: 0 });
            fx = createEffect(() => { runs++; s.n++; return () => { if (fx.effect._disposed) start(); }; });
        }
        const held = [];
        try {
            start(); await settle();
            for (let i = 0; i < 3; i++) { held.push(runs); await settle(); }
        } finally { w.off(); onLoopStop(null); }
        const got = { generations, stops: stops(w), calls, held: held.every(n => n === held[0]), thrown: w.errs.some(e => e.includes('loop stopped')) };
        generations = GUARD; fx.dispose();   // its cleanup would start another
        assert.deepEqual(got, { generations: 1, stops: 1, calls: 1, held: true, thrown: true }, JSON.stringify(held));
    });
    // Premises the fatal rules rest on (triage loop-stop-r4, "What is"): normal trees stay at
    // causal depth 1 (P2), so only chains reach the depth path
    it('premise P2: a 25-deep template-nested tree mounts at causal depth 1', async () => {
        let max = 0, n = 0;
        defineComponent('ls-pz-deep', class extends Component {
            static props = { d: 0 };
            mounted() { n++; max = Math.max(max, getRunDepth()); }
            template() { return this.props.d < 25 ? html`<ls-pz-deep d="${this.props.d + 1}"></ls-pz-deep>` : html`<i></i>`; }
        });
        const el = document.createElement('ls-pz-deep'); document.body.appendChild(el); await settle();
        el.remove(); await settle();
        assert.deepEqual({ max, n }, { max: 1, n: 26 });
    });
});

// The circuit breaker (round 2026-12-07-circuit-breaker-r4-pair): one count per pass of each of
// the three loops, nothing named or disposed
describe('loop stop: the circuit breaker', function (it) {
    // a clock the rows advance themselves: the breaker reads performance.now()
    const fakeClock = () => {
        const real = performance.now, c = { t: real.call(performance) };
        performance.now = () => c.t;
        c.off = () => { delete performance.now; };
        return c;
    };
    // E6 (Astra, f3.mjs): no key recurs and no chain grows; only the batch count sees them
    // (break: drop the batch trigger in flushEffects - both run to the guard)
    it('E6: a relay between two effects is stopped by the effect flush', async () => {
        const GUARD = 1e6, s = reactive({ a: 0, b: 0 }); let rounds = 0;
        const w = watch(); onLoopStop(() => {});
        const x = createEffect(() => { const a = s.a; if (a && ++rounds < GUARD) { s.b = a; } });
        const y = createEffect(() => { const b = s.b; if (b) { s.a = b + 1; } });
        const t0 = performance.now();
        flushSync(() => { s.a = 1; });
        while (performance.now() - t0 < 3000 && !stops(w)) await new Promise(r => setTimeout(r, 10));
        const ms = performance.now() - t0;
        await settle(); w.off(); onLoopStop(null); x.dispose(); y.dispose();
        assert.ok(rounds < GUARD && ms < 3000, `rounds ${rounds}, ${Math.round(ms)}ms`);
        assert.equal(stops(w), 1);
        assert.ok(w.lines.some(l => l.includes('loop stopped') && l.includes('(the effect flush last)')), w.lines.join(' | '));
    });
    it('E6: a fresh effect each round is stopped by the effect flush', async () => {
        const GUARD = 1e6; let rounds = 0; const made = [];
        function next() {
            const s = reactive({ ready: false });
            made.push(createEffect(() => { if (!s.ready) return; if (++rounds < GUARD) withoutTracking(next); }));
            s.ready = true;
        }
        const w = watch(); onLoopStop(() => {});
        const t0 = performance.now();
        flushSync(next);
        while (performance.now() - t0 < 3000 && !stops(w)) await new Promise(r => setTimeout(r, 10));
        const ms = performance.now() - t0;
        await settle(); w.off(); onLoopStop(null); made.forEach(e => e.dispose());
        assert.ok(rounds < GUARD && ms < 3000, `rounds ${rounds}, ${Math.round(ms)}ms`);
        assert.equal(stops(w), 1);
    });
    // E7: append recursion (break: drop the depth cap - it runs to the guard)
    it('E7: a mounted() that appends the next copy of itself is stopped as a chain', async () => {
        const GUARD = 3000; let n = 0;
        defineComponent('ls-cb-append', class extends Component {
            mounted() { if (++n < GUARD) this.appendChild(document.createElement('ls-cb-append')); }
        });
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('ls-cb-append'), t0 = performance.now();
        document.body.appendChild(el);
        while (performance.now() - t0 < 6000 && !stops(w) && n < GUARD) await new Promise(r => setTimeout(r, 50));
        const ms = performance.now() - t0;
        await settle(); w.off(); onLoopStop(null); el.remove(); await settle();
        assert.ok(n < GUARD && ms < 3000, `links ${n}, ${Math.round(ms)}ms`);
        assert.equal(stops(w), 1);
        assert.ok(w.lines.some(l => l.includes('a chain of mounted() hooks')), w.lines.join(' | '));
    });
    // E10 (probes/tri/a1.test.js): nothing is disposed, so no cleanup runs inside the stop, and the
    // update queued before it is dropped
    it('E10: a stop runs no cleanup, and drops an update queued before it', async () => {
        const s = reactive({ value: 0 });
        let delivered = 0, cleanups = 0;
        const d = createEffect(() => { delivered = s.value; });
        defineComponent('ls-cb-a1', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; this.passes = 0; }
            template() {
                void this.state.n;
                if (++this.passes === 2) createEffect(() => () => { cleanups++; flushEffects(); });
                return html`<i></i>`;
            }
        });
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('ls-cb-a1');
        document.body.append(el);
        await new Promise(r => setTimeout(r, 0));
        for (let i = 0; i < 3; i++) { el.state.n++; flushEffects(); }   // pass 2 creates the cleanup effect
        s.value = 1;   // queued before the stop
        stopNow();
        await new Promise(r => setTimeout(r, 0));
        const got = { cleanups, delivered };
        await settle(); w.off(); onLoopStop(null); el.remove(); d.dispose(); await settle();
        assert.deepEqual(got, { cleanups: 0, delivered: 0 });
    });
    // E11: onLoopStop(fn) calls fn(error) - no element, for a component's render loop too
    it('E11: the handler is called with the error alone', async () => {
        defineComponent('ls-cb-self', class extends Component {
            constructor(p) { super(p); this.state = { go: false, n: 0 }; }
            template() { if (this.state.go) this.state.n = this.state.n + 1; return html`<b>${this.state.n}</b>`; }
        });
        const el = document.createElement('ls-cb-self'); document.body.appendChild(el); await settle();
        const w = watch(); let args = null;
        onLoopStop((...a) => { args = a; });
        flushSync(() => { el.state.go = true; });
        const t0 = performance.now();
        while (performance.now() - t0 < 3000 && !args) await new Promise(r => setTimeout(r, 10));
        await settle(); w.off(); onLoopStop(null); el.remove(); await settle();
        assert.deepEqual({ n: args && args.length, error: !!(args && args[0] instanceof Error) }, { n: 1, error: true });
    });
    // E14 (Astra plan #1): finite work on a slow device - 45 rows, each mounted() writing its own
    // state under flushSync(), 101ms a render - is not a loop: batches have no slow rule
    it('E14: 45 sibling rows, each a flushSync() in mounted() at 101ms a render, all render with no stop', async () => {
        let rendered = 0;
        defineComponent('ls-cb-row', class extends Component {
            constructor(p) { super(p); this.state = { show: false }; }
            mounted() { flushSync(() => { this.state.show = true; }); }
            template() { if (this.state.show) { clock.t += 101; rendered++; } return html`<i>${this.state.show ? 'y' : 'n'}</i>`; }
        });
        const host = document.createElement('div'), w = watch(); onLoopStop(() => {});
        const clock = fakeClock();
        try {
            for (let i = 0; i < 45; i++) host.appendChild(document.createElement('ls-cb-row'));
            try { flushSync(() => document.body.appendChild(host)); } catch (e) { /* asserted below */ }
        } finally { clock.off(); }
        await settle(); w.off(); onLoopStop(null);
        const shown = host.querySelectorAll('i').length && [...host.querySelectorAll('i')].filter(i => i.textContent === 'y').length;
        host.remove(); await settle();
        assert.deepEqual({ rendered, shown, stops: stops(w) }, { rendered: 45, shown: 45, stops: 0 });
    });
    // E15 (Astra plan #2): a job queued after a stop, from the stack of the chain the stop ended,
    // starts a chain of its own: depth 1 (owner, "Recovery job only"). The depth is asserted, not
    // only the delivery
    it('E15: a recovery job queued after a stop does not inherit the stopped chain', async () => {
        let delivered = 0, depth = -1;
        const w = watch(); onLoopStop(() => {});
        function parent() {
            if (getRunDepth() < 99) return afterCommit(parent);
            stopNow();
            afterCommit(() => { delivered++; depth = getRunDepth(); });
        }
        afterCommit(parent);
        await new Promise(r => setTimeout(r, 20));
        await settle(); w.off(); onLoopStop(null);
        assert.deepEqual({ delivered, depth, stops: stops(w) }, { delivered: 1, depth: 1, stops: 1 });
    });
    // E8 (B4a): a no-work append recursion is stopped at the depth cap (break: drop the cap). The
    // settle queue yields at 1,000 jobs, so the cap is reached on a later task
    it('E8: a no-work mounted() append recursion is stopped at the depth cap', async () => {
        const GUARD = 5000; let n = 0, at = 0;
        defineComponent('ls-cb-zero', class extends Component {
            mounted() { n++; if (n < GUARD) this.appendChild(document.createElement('ls-cb-zero')); }
        });
        const root = document.createElement('div'); root.style.display = 'none'; document.body.appendChild(root);
        const w = watch(); onLoopStop(() => {});
        const oe = console.error; console.error = (...a) => { if (!at) at = performance.now(); oe(...a); };
        const t0 = performance.now();
        try {
            root.appendChild(document.createElement('ls-cb-zero'));
            while (performance.now() - t0 < 3000 && !stops(w)) await new Promise(r => setTimeout(r, 10));
            await new Promise(r => setTimeout(r, 0));
        } finally { console.error = oe; }
        const ms = at ? at - t0 : -1;
        root.remove(); await settle(); w.off(); onLoopStop(null);
        const line = w.lines.find(l => l.includes('loop stopped')) || '';
        assert.deepEqual({ stops: stops(w), cap: line.includes('(the depth cap)'), bounded: ms >= 0 && ms < 3000 }, { stops: 1, cap: true, bounded: true }, `n ${n}, ${Math.round(ms)}ms ${line.slice(0, 90)}`);
    });
    // E13, KNOWN LIMIT (owner, round r4-pair Q2 "Document it"; docs/reactivity.md): an effect that
    // reads a getter whose source changed in the loop's last round, still pending when the stop
    // comes, is dropped with the rest and is not re-run by later writes to that source. A fix
    // turns this row red on purpose (probes/tri/pending-at-stop.mjs)
    it('E13 known limit: a reader through a dirty getter, pending at the stop, stays stale', async () => {
        const w = watch(); onLoopStop(() => {});
        const store = reactive({ flag: 0 }), doubled = computed(() => store.flag * 2);
        const viaComputed = [], direct = [];
        const fx = [];
        fx.push(createEffect(() => { viaComputed.push(doubled.get()); }));
        fx.push(createEffect(() => { direct.push(store.flag); }));
        await new Promise(r => setTimeout(r, 0));
        store.flag = 1;   // both readers pending
        stopNow();        // dropped at the stop
        await new Promise(r => setTimeout(r, 30));
        store.flag = 5; await new Promise(r => setTimeout(r, 30));
        store.flag = 6; await new Promise(r => setTimeout(r, 30));
        const got = { stops: stops(w), direct, viaComputed, readNow: doubled.get() };
        fx.forEach(e => e.dispose()); w.off(); onLoopStop(null);
        assert.deepEqual(got, { stops: 1, direct: [0, 5, 6], viaComputed: [0], readNow: 12 }, JSON.stringify(got));
    });
    // E5: a stop starts every count over, so the app's own recovery later in the same task runs
    // (variant B, which kept the batch count, stopped it at once)
    it('E5: after a stop, a write to an unrelated component in the same task renders', async () => {
        defineComponent('ls-cb-other', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { return html`<b>${this.state.n}</b>`; }
        });
        const b = document.createElement('ls-cb-other');
        document.body.append(b); await settle();
        const w = watch(); onLoopStop(() => {});
        let shown = null;
        stopNow();
        flushSync(() => { b.state.n = 5; }); shown = b.textContent;
        await settle(); w.off(); onLoopStop(null); b.remove(); await settle();
        assert.deepEqual({ shown, stops: stops(w) }, { shown: '5', stops: 1 });
    });
});

// Confirmation (R2 Fable #1; owner: "confirmation passes"): a count first found past its clock trips
// only 20 passes (links) later. A burst, then the app's own long work, then a few writes is finite
// work, not a loop: before, the second was entirely the app's and the next pass tripped
describe('loop stop: confirmation passes', function (it) {
    defineComponent('ls-cf-row', class extends Component {
        constructor(p) { super(p); this.state = { h: 0 }; }
        mounted() { flushSync(() => { this.state.h = 1; }); }   // a row that measures itself
        template() { return html`<i>${this.state.h}</i>`; }
    });
    defineComponent('ls-cf-text', class extends Component {
        constructor(p) { super(p); this.state = { rows: [], ready: false, k: 0 }; }
        template() { return html`<p>${this.state.ready ? 'ready' : 'loading'}</p>${each(this.state.rows, r => html`<div><ls-cf-row></ls-cf-row></div>`, r => r)}`; }
    });
    defineComponent('ls-cf-attr', class extends Component {
        constructor(p) { super(p); this.state = { rows: [], ready: false, k: 0 }; }
        template() { return html`<p class="${this.state.ready ? 'ready' : 'loading'}">${this.state.k}</p>${each(this.state.rows, r => html`<div><ls-cf-row></ls-cf-row></div>`, r => r)}`; }
    });
    for (const [kind, writes] of [['text', 0], ['attr', 0], ['attr', 5]])
        it(`60 rows that flushSync() in mounted(), 1.1s of the app's own work, then ${writes} flushSync() writes and one write: not stopped (${kind})`, async () => {
            const el = document.createElement('ls-cf-' + kind); document.body.appendChild(el); await settle();
            const w = watch();
            el.state.rows = Array.from({ length: 60 }, (_, i) => i);
            await nextRender();
            busy(1100);
            try { for (let i = 1; i <= writes; i++) flushSync(() => { el.state.k = i; }); } catch { /* a stop */ }
            el.state.ready = true;
            await settle(); w.off();
            const p = el.querySelector('p'), got = { stops: stops(w), shown: kind === 'text' ? p.textContent : p.className };
            el.remove(); await settle();
            assert.deepEqual(got, { stops: 0, shown: 'ready' });
        });
    let cf = null;
    defineComponent('ls-cf-link', class extends Component {
        static props = { n: 0 };
        mounted() {
            cf.links++;
            const n = this.props.n;
            if (n === cf.workAt) busy(cf.work);
            if (n < cf.total) { const c = document.createElement('ls-cf-link'); c.n = n + 1; cf.box.appendChild(c); }
        }
    });
    for (const [total, workAt, work] of [[110, 102, 1100], [50, 25, 2100]])
        it(`a chain ${total} links deep with ${work}ms of the app's own work at link ${workAt}: not stopped`, async () => {
            cf = { links: 0, total, workAt, work, box: document.body.appendChild(document.createElement('div')) };
            const w = watch();
            const c = document.createElement('ls-cf-link'); c.n = 1; cf.box.appendChild(c);
            for (let i = 0; i < 40 && cf.links < total && !stops(w); i++) await settle();
            w.off();
            const got = { links: cf.links, stops: stops(w) };
            cf.box.remove(); cf = null; await settle();
            assert.deepEqual(got, { links: total, stops: 0 });
        });
});
