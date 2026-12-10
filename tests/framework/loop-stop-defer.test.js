/**
 * The loop breaker's yields and its stop. Past its budget in one task (1,000 passes, or 1 s from
 * the 20th) the rest is deferred to the next task, with one warning; work that keeps going without
 * the framework once ending a task quiet is stopped at 50,000 passes. No busy-waits: a pause is a
 * stubbed clock.
 */
import { describe, assert } from './test-runner.js';
import { createEffect, reactive, withoutTracking, flushEffects } from '../../lib/core/reactivity.js';
import { defineComponent, html, each, when, Component, flushSync, flushRenders, nextRender, onLoopStop } from '../../lib/framework.js';
import { enableRouting, getRouter } from '../../lib/router.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const until = async (pred, ms = 8000) => { const t0 = performance.now(); while (!pred() && performance.now() - t0 < ms) await new Promise(r => setTimeout(r, 20)); };
const watch = () => {
    const lines = [], warns = [], oe = console.error, ow = console.warn;
    console.error = (...a) => { lines.push(String(a[0])); };
    console.warn = (...a) => { warns.push(String(a[0])); };
    const h = (e) => { e.preventDefault(); };
    window.addEventListener('error', h);
    return { lines, warns, off: () => { console.error = oe; console.warn = ow; window.removeEventListener('error', h); } };
};
const stops = (w) => w.lines.filter(l => l.includes('loop stopped')).length;
const defers = (w) => w.warns.filter(l => l.includes('continues in the next task')).length;

describe('loop stop: loops are stopped across yields', function (it) {
    it('an effect that writes what it reads: one stop', async () => {
        const s = reactive({ n: 0 }); let runs = 0;
        const w = watch(); onLoopStop(() => {});
        const e = createEffect(() => { runs++; if (s.n) s.n = s.n + 1; });
        const t0 = performance.now();
        s.n = 1;
        await until(() => stops(w) > 0);
        const ms = Math.round(performance.now() - t0);
        await settle(); w.off(); onLoopStop(null); e.dispose();
        assert.equal(stops(w), 1, `stops ${stops(w)} after ${runs} runs, ${ms}ms`);
        assert.ok(defers(w) >= 1, 'it deferred first, with a warning');
        console.log(`[loop-stop-defer] self-loop: ${runs} runs, ${ms}ms, ${defers(w)} warning(s)`);
    });
    it('a relay between two effects: one stop', async () => {
        const s = reactive({ a: 0, b: 0 });
        const w = watch(); onLoopStop(() => {});
        const x = createEffect(() => { const a = s.a; if (a) s.b = a; });
        const y = createEffect(() => { const b = s.b; if (b) s.a = b + 1; });
        try { flushSync(() => { s.a = 1; }); } catch (e) { /* a stop */ }
        await until(() => stops(w) > 0);
        await settle(); w.off(); onLoopStop(null); x.dispose(); y.dispose();
        assert.equal(stops(w), 1);
    });
    it('a render that writes its own state: one stop', async () => {
        defineComponent('lsd-render', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { const n = this.state.n; if (n > 0) this.state.n = n + 1; return html`<i>${n}</i>`; }
        });
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('lsd-render');
        document.body.append(el);
        await settle();
        el.state.n = 1;
        await until(() => stops(w) > 0);
        await settle(); w.off(); onLoopStop(null); el.remove();
        assert.equal(stops(w), 1);
    });
    it('an echo through queueMicrotask: one stop', async () => {
        const s = reactive({ n: 0 });
        const w = watch(); onLoopStop(() => {});
        const e = createEffect(() => { const n = s.n; if (n) queueMicrotask(() => { s.n = n + 1; }); });
        s.n = 1;
        await until(() => stops(w) > 0);
        await settle(); w.off(); onLoopStop(null); e.dispose();
        assert.equal(stops(w), 1);
    });
    it('a mounted() that appends the next copy of itself: stopped at the depth cap', async () => {
        let n = 0;
        defineComponent('lsd-append', class extends Component {
            mounted() { if (++n < 5000) this.appendChild(document.createElement('lsd-append')); }
        });
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('lsd-append');
        document.body.appendChild(el);
        await until(() => stops(w) > 0);
        await settle(); w.off(); onLoopStop(null); el.remove(); await settle();
        assert.equal(stops(w), 1, `links ${n}`);
        assert.ok(w.lines.some(l => l.includes('(the depth cap)')), w.lines.join(' | '));
    });
});

describe('defer spike: loops are stopped (2)', function (it) {
    // Fable F1's guard: the mounts a render queues at once are one pass of the stop's count, but a
    // chain that queues one mount at a time is counted per link (it is the async chain Astra F2 found)
    it('a mounted() that, after an await, replaces itself with the next copy: one stop', async () => {
        let n = 0, live = true;
        defineComponent('lsd-hop', class extends Component {
            async mounted() { n++; await Promise.resolve(); if (!live) return; const next = document.createElement('lsd-hop'); this.after(next); this.remove(); }
        });
        const host = document.createElement('div'); document.body.append(host);
        const w = watch(); onLoopStop(() => {});
        host.appendChild(document.createElement('lsd-hop'));
        await until(() => stops(w) > 0, 60000);
        live = false; await settle(); w.off(); onLoopStop(null); host.remove();
        assert.equal(stops(w), 1, `hops ${n}, ${w.lines.join(' | ').slice(0, 300)}`);
    });
});

describe('loop stop: finite work completes across yields', function (it) {
    // Astra r2 F3: the pass that starts a yield is not charged; it is charged once, when it runs
    it('one pause (a stubbed 1001ms) inside 49,950 finite effect passes is a yield, not a stop', async () => {
        const realNow = performance.now.bind(performance); let skew = 0;
        performance.now = () => realNow() + skew;
        const s = reactive({ i: 0 }); let rows = 0;
        const w = watch(); onLoopStop(() => {});
        const e = createEffect(() => { const i = s.i; if (!i) return; rows++; if (i === 20) skew += 1001; if (i < 49950) s.i = i + 1; });
        try { s.i = 1; await until(() => rows >= 49950 || stops(w) > 0, 60000); await settle(); }
        finally { performance.now = realNow; e.dispose(); w.off(); onLoopStop(null); }
        assert.deepEqual({ rows, stops: stops(w) }, { rows: 49950, stops: 0 });
    });
    // Astra r2 F2: a flushRenders() inside a running effect flush that has no DOM writes to apply is not a pass
    it('500 effects calling flushRenders() on each of 149 updates: no stop, all painted', async () => {
        const s = reactive({ v: 0, summary: 0 }); let painted = 0;
        const fx = [createEffect(() => { painted = s.summary; }), createEffect(() => { s.summary = s.v; })];
        for (let i = 0; i < 500; i++) fx.push(createEffect(() => { if (s.v) flushRenders(); }));
        const w = watch(); onLoopStop(() => {});
        try { for (let v = 1; v <= 149; v++) { s.v = v; await nextRender(); } await settle(); }
        finally { fx.forEach(e => e.dispose()); w.off(); onLoopStop(null); }
        assert.deepEqual({ painted, stops: stops(w) }, { painted: 149, stops: 0 });
    });
    // Fable F1: 50,010 components from one render are finite work, not a loop
    it('a 5001 x 10 grid of components in one render: all mounted, no stop, no "probably a loop"', async () => {
        let mounted = 0;
        defineComponent('lsd-cell', class extends Component {
            static props = { v: 0 };
            mounted() { mounted++; }
            template() { return html`<b>${this.props.v}</b>`; }
        });
        defineComponent('lsd-grid', class extends Component {
            constructor(p) { super(p); this.state = { rows: [] }; }
            template() { return html`<table>${each(this.state.rows, (r) => html`<tr>${each(r, (c) => html`<td><lsd-cell v="${c}"></lsd-cell></td>`)}</tr>`)}</table>`; }
        });
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('lsd-grid'); document.body.append(el);
        await settle();
        el.state.rows = Array.from({ length: 5001 }, (_, i) => Array.from({ length: 10 }, (_, j) => i * 10 + j));
        await until(() => mounted >= 50010 || stops(w) > 0, 30000);
        await settle(); w.off(); onLoopStop(null);
        const cells = el.querySelectorAll('lsd-cell').length; el.remove(); await settle();
        assert.deepEqual({ cells, mounted, stops: stops(w), loopErrors: w.lines.filter(l => l.includes('probably a loop')).length },
            { cells: 50010, mounted: 50010, stops: 0, loopErrors: 0 }, `defers ${defers(w)}`);
    });
    it('a pause between two bursts of 200 flushSync() writes (a debugger, an alert()) is never a stop: at most a deferral', async () => {
        // red on eb90e90: 100 passes, a second from the 20th, 20 more - stopped
        defineComponent('lsd-pause', class extends Component {
            static props = { v: 0 };
            template() { return html`<b>${this.props.v}</b>`; }
        });
        const el = document.createElement('lsd-pause');
        document.body.append(el);
        await settle();
        const w = watch(); onLoopStop(() => {});
        const real = performance.now; let skew = 0;
        performance.now = () => real.call(performance) + skew;
        try {
            for (let i = 1; i <= 200; i++) flushSync(() => { el.v = i; });
            skew = 5000;   // the user reads a confirm() for five seconds
            for (let i = 201; i <= 400; i++) flushSync(() => { el.v = i; });
        } catch (e) { /* a stop: asserted below */ } finally { delete performance.now; }
        await nextRender();
        const text = el.textContent;
        await settle(); w.off(); onLoopStop(null); el.remove();
        const got = { stops: stops(w), text, defers: defers(w) };
        assert.ok(got.stops === 0 && text === '400' && got.defers <= 1, 'got ' + JSON.stringify(got));
    });
    it('1500 flushSync() writes in one task: deferred once, flushSync returns its value, nextRender sees the end', async () => {
        defineComponent('lsd-many', class extends Component {
            static props = { v: 0 };
            template() { return html`<b>${this.props.v}</b>`; }
        });
        const el = document.createElement('lsd-many');
        document.body.append(el);
        await settle();
        const w = watch(); onLoopStop(() => {});
        let ret;
        for (let i = 1; i <= 1500; i++) ret = flushSync(() => { el.v = i; return 'value'; });
        const inTask = Number(el.textContent);
        await nextRender();
        const after = el.textContent;
        await settle(); w.off(); onLoopStop(null); el.remove();
        assert.deepEqual({ stops: stops(w), defers: defers(w), ret, after }, { stops: 0, defers: 1, ret: 'value', after: '1500' });
        assert.ok(inTask < 1500, `the task saw ${inTask}: the rest was deferred`);
    });
    it('400 components whose own effect calls flushSync(): all current, no stop', async () => {
        const store = reactive({ v: 0 }); const els = [];
        defineComponent('lsd-fs', class extends Component {
            constructor(p) { super(p); this.state = { seen: 0 }; }
            mounted() { this._e = createEffect(() => { const v = store.v; withoutTracking(() => flushSync(() => { this.state.seen = v; })); }); }
            unmounted() { this._e.dispose(); }
            template() { return html`<i>${this.state.seen}</i>`; }
        });
        for (let i = 0; i < 400; i++) { const e = document.createElement('lsd-fs'); els.push(e); document.body.append(e); }
        await settle();
        const w = watch(); onLoopStop(() => {});
        store.v = 7;
        await nextRender(); await settle();
        const stale = els.filter(e => e.textContent !== '7').length;
        w.off(); onLoopStop(null); els.forEach(e => e.remove());
        assert.deepEqual({ stops: stops(w), stale }, { stops: 0, stale: 0 });
    });
    it('a finite 1100-link mounted() chain completes, with one deferral', async () => {
        let n = 0;
        defineComponent('lsd-chain', class extends Component {
            mounted() { if (++n < 1100) this.parentNode.appendChild(document.createElement('lsd-chain')); }
        });
        const host = document.createElement('div'); document.body.append(host);
        const w = watch(); onLoopStop(() => {});
        host.appendChild(document.createElement('lsd-chain'));
        await until(() => n >= 1100 || stops(w) > 0);
        await settle(); w.off(); onLoopStop(null); host.remove();
        assert.deepEqual({ n, stops: stops(w), defers: defers(w) }, { n: 1100, stops: 0, defers: 1 });
    });
    // one render's block of mounts is one pass toward the yield's budget, as toward the stop
    let manyMounted = 0, manyAt = -1, manyHook = null;
    defineComponent('lsd-mount-row', class extends Component {
        mounted() { if (++manyMounted === manyAt) manyHook(); }
        template() { return html`<i></i>`; }
    });
    defineComponent('lsd-mount-many', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`${each(Array.from({ length: this.state.n }, (_, i) => i), () => html`<lsd-mount-row></lsd-mount-row>`, (i) => i)}`; }
    });
    const renderMany = async (at, hook) => {
        manyMounted = 0; manyAt = at; manyHook = hook;
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('lsd-mount-many'); document.body.append(el); await settle();
        flushSync(() => { el.state.n = 1500; });
        const inTask = manyMounted;
        await until(() => manyMounted >= 1500 || stops(w) > 0); await settle();
        w.off(); onLoopStop(null); el.remove(); await settle();
        return { inTask, mounted: manyMounted, defers: defers(w), stops: stops(w) };
    };
    it('one render of 1,500 components with mounted(): all mounted inside flushSync(), no yield warning', async () => {
        const got = await renderMany(-1, null);
        assert.deepEqual(got, { inTask: 1500, mounted: 1500, defers: 0, stops: 0 });
    });
    it('one render of 1,500 mounts with a stubbed 1001ms in the 100th mounted(): one yield, the rest on a later task', async () => {
        const realNow = performance.now.bind(performance); let skew = 0;
        performance.now = () => realNow() + skew;
        let got;
        try { got = await renderMany(100, () => { skew += 1001; }); } finally { performance.now = realNow; }
        assert.ok(got.inTask < 1500, `mounted in the task: ${got.inTask}`);
        assert.deepEqual({ mounted: got.mounted, defers: got.defers, stops: got.stops }, { mounted: 1500, defers: 1, stops: 0 });
    });
    it('a promise-driven mount-batch loop of 50 pages with a stubbed 1001ms on page 10: it yields, every page mounts, no stop', async () => {
        let cells = 0;
        defineComponent('lsd-page-cell', class extends Component {
            mounted() { cells++; if (this._notify) this._notify(); }
            template() { return html`<i></i>`; }
        });
        const realNow = performance.now.bind(performance); let skew = 0;
        performance.now = () => realNow() + skew;
        const box = document.createElement('div'); document.body.append(box);
        const w = watch(); let onStop; const stopped = new Promise(r => { onStop = r; }); onLoopStop(() => onStop());
        let pages = 0;
        try {
            for (; pages < 50 && stops(w) === 0; pages++) {
                if (pages === 10) skew += 1001;
                const r = Promise.withResolvers(); box.textContent = '';
                for (let i = 0; i < 1001; i++) { const el = document.createElement('lsd-page-cell'); if (i === 1000) el._notify = r.resolve; box.appendChild(el); }
                await Promise.race([r.promise, stopped]);
            }
            await settle();
        } finally { performance.now = realNow; w.off(); onLoopStop(null); box.remove(); }
        assert.ok(defers(w) >= 1, 'it yielded');
        assert.deepEqual({ pages, cells, stops: stops(w) }, { pages: 50, cells: 50050, stops: 0 });
    });
});

// An animation that gives the browser a turn between steps is never stopped, however long it runs.
// Each row runs past 50,000 counted passes in all (a blink costs about 2.5), so it is stopped if a
// task stops being a turn. Nested setTimeout(0) is clamped to 4ms, so the timer rows blink 25 times
// a task (each flushSync() a pass of its own) over 2,000 tasks instead of running 20,000 tasks
describe('loop stop: an animation blinking a component is not stopped', function (it) {
    let blinkMounts = 0;
    defineComponent('lsd-blink-dot', class extends Component {
        mounted() { blinkMounts++; }
        template() { return html`<b>*</b>`; }
    });
    defineComponent('lsd-blink', class extends Component {
        constructor(p) { super(p); this.state = { on: false }; }
        template() { return html`<p>${when(this.state.on, () => html`<lsd-blink-dot></lsd-blink-dot>`)}</p>`; }
    });
    const blink = async (rounds, perTask, step) => {
        blinkMounts = 0;
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('lsd-blink'); document.body.append(el); await settle();
        let i = 0, flips = 0;
        const toggle = () => {
            if (perTask === 1) { el.state.on = !el.state.on; flips++; }
            else for (let k = 0; k < perTask && stops(w) === 0; k++) { try { flushSync(() => { el.state.on = !el.state.on; }); } catch (e) { /* a stop: counted below */ } flips++; }
            return ++i < rounds && stops(w) === 0;
        };
        try { await step(toggle); await settle(); } finally { w.off(); onLoopStop(null); }
        const got = { rounds: i, mounts: blinkMounts, stops: stops(w), banner: !!document.querySelector('[data-vdx-loop-stop]') };
        document.querySelector('[data-vdx-loop-stop]')?.remove(); el.remove(); await settle();
        return { got, onFlips: Math.ceil(flips / 2) };
    };
    it('toggled from requestAnimationFrame (stubbed to a task), 30,000 frames', async () => {
        const ch = new MessageChannel(); const raf = (cb) => { ch.port1.onmessage = cb; ch.port2.postMessage(0); };
        const { got } = await blink(30000, 1, (toggle) => new Promise(done => { const f = () => (toggle() ? raf(f) : done()); raf(f); }));
        ch.port1.close();
        assert.deepEqual(got, { rounds: 30000, mounts: 15000, stops: 0, banner: false });
    });
    it('toggled from a setTimeout(0) chain, 2,000 tasks of 25 blinks', async () => {
        const { got, onFlips } = await blink(2000, 25, (toggle) => new Promise(done => { const f = () => (toggle() ? setTimeout(f, 0) : done()); setTimeout(f, 0); }));
        assert.deepEqual(got, { rounds: 2000, mounts: onFlips, stops: 0, banner: false });
    });
    it('toggled through an awaited timer promise, 2,000 tasks of 25 blinks', async () => {
        const { got, onFlips } = await blink(2000, 25, async (toggle) => { while (toggle()) await new Promise(r => setTimeout(r)); });
        assert.deepEqual(got, { rounds: 2000, mounts: onFlips, stops: 0, banner: false });
    });
});

// A typical app does not lose work to a yield: no lost write, no stuck navigation, no lost
// mounted(). The order of held work after a yield is the framework's, not the order it was asked
// for (docs/reactivity.md, known limits), so the rows assert counts and final values
describe('loop stop: an app action during a held yield', function (it) {
    // a burst of 1,001 flushSync() writes yields: the rest of this task's work is held for the resume
    // bounded: held work that never resumes fails the row instead of hanging the run
    const rendered = () => Promise.race([nextRender().then(() => true), new Promise(r => setTimeout(() => r(false), 3000))]);
    const yieldNow = () => {
        const z = reactive({ k: 0 }), e = createEffect(() => { void z.k; });
        for (let i = 0; i < 1001; i++) flushSync(() => { z.k++; });
        e.dispose();
    };
    // a template-nested child's mounted() runs before its parent's, yield or not (measured both ways)
    it('a parent mounted during a yield: each mounted() runs once, in the order it has without a yield; effects read the final state', async () => {
        const log = [], s = reactive({ v: 1 }), reads = [];
        defineComponent('lsd-y-child', class extends Component { mounted() { log.push('child'); } template() { return html`<i>${s.v}</i>`; } });
        defineComponent('lsd-y-parent', class extends Component { mounted() { log.push('parent'); } template() { return html`<lsd-y-child></lsd-y-child>`; } });
        const e = createEffect(() => { reads.push(s.v); });
        const w = watch(); onLoopStop(() => {});
        await settle();
        yieldNow();
        const p = document.createElement('lsd-y-parent'); document.body.append(p);
        s.v = 2;
        const held = defers(w);
        const resolved = await rendered();
        const got = { held, resolved, log: log.slice(), last: reads[reads.length - 1], shown: p.textContent, stops: stops(w) };
        await settle(); w.off(); onLoopStop(null); e.dispose(); p.remove(); await settle();
        assert.deepEqual(got, { held: 1, resolved: true, log: ['child', 'parent'], last: 2, shown: '2', stops: 0 }, JSON.stringify(got));
    });
    it('an x-model field written during a yield ends with the written value, and its state matches', async () => {
        defineComponent('lsd-y-form', class extends Component {
            constructor(p) { super(p); this.state = { v: 'initial' }; }
            template() { return html`<input x-model="v">`; }
        });
        const f = document.createElement('lsd-y-form'); document.body.append(f);
        const w = watch(); onLoopStop(() => {});
        await settle();
        const input = f.querySelector('input');
        yieldNow();
        input.value = 'typed'; input.dispatchEvent(new Event('input', { bubbles: true }));
        const held = defers(w);
        const resolved = await rendered(); await settle();
        const got = { held, resolved, field: input.value, state: f.state.v, stops: stops(w) };
        w.off(); onLoopStop(null); f.remove(); await settle();
        assert.deepEqual(got, { held: 1, resolved: true, field: 'typed', state: 'typed', stops: 0 }, JSON.stringify(got));
    });
    // HTML5 mode (a <base>): navigate() routes in the calling task, so the new page's mounted() is
    // what the yield holds. Hash mode routes on the hashchange task, after the yield
    it('router.navigate() during a yield: the new page is in the outlet, mounted once, and the URL is its', async () => {
        const mounts = [];
        defineComponent('lsd-y-a', class extends Component { template() { return html`<i class="a">a</i>`; } });
        defineComponent('lsd-y-b', class extends Component { mounted() { mounts.push('b'); } template() { return html`<i class="b">b</i>`; } });
        defineComponent('lsd-y-shell', class extends Component {
            template() { return html`<router-outlet class="o"></router-outlet>`; }
            mounted() { enableRouting(this.querySelector('router-outlet'), { '/': { component: 'lsd-y-a' }, '/b/': { component: 'lsd-y-b' } }); }
        });
        const prevUrl = location.href, dir = location.pathname.replace(/[^/]*$/, '');
        const base = document.createElement('base'); base.href = dir;
        if (getRouter()) getRouter().destroy();
        document.head.prepend(base);
        history.replaceState(null, '', dir);
        const shell = document.createElement('lsd-y-shell');
        const w = watch(); onLoopStop(() => {});
        let got;
        try {
            document.body.append(shell);
            await until(() => !!shell.querySelector('.a'), 3000); await settle();
            yieldNow();
            getRouter().navigate('/b/');
            const held = defers(w), heldMount = mounts.length === 0;
            const resolved = await rendered(); await settle();
            const o = shell.querySelector('.o');
            got = { held, heldMount, resolved, page: o.children.length === 1 && o.firstElementChild.tagName, mounts: mounts.slice(),
                path: location.pathname.slice(dir.length - 1), stops: stops(w) };
        } finally {
            w.off(); onLoopStop(null);
            if (getRouter()) getRouter().destroy();
            shell.remove(); base.remove(); history.replaceState(null, '', prevUrl); await settle();
        }
        assert.deepEqual(got, { held: 1, heldMount: true, resolved: true, page: 'LSD-Y-B', mounts: ['b'], path: '/b/', stops: 0 }, JSON.stringify(got));
    });
});
