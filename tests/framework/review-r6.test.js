/**
 * Review round 6 (1.3.0): rows for the plan's items, each added with its item.
 * Record: triage/2026-12-03-v1x-review-r6 (plan.md; the rows began as plan-checks/zz6p-*).
 */

import { describe, assert } from './test-runner.js';
import { linked, isWritten } from '../../lib/utils.js';
import { createEffect, reactive } from '../../lib/core/reactivity.js';
import { versionedList } from '../../lib/framework.js';
import { defineComponent, html, Component, createStore, flushSync, flushRenders, nextRender, each, when } from '../../lib/framework.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
// Window errors (reported on a timer) collected until off(); Firefox prefixes "Error: ", Chromium "Uncaught Error: "
const watch = () => { const errs = []; const h = (e) => { errs.push(e.error ? e.error.message : e.message.replace(/^(Uncaught )?Error: /, '')); e.preventDefault(); }; window.addEventListener('error', h); return { errs, off: () => window.removeEventListener('error', h) }; };

// ---- Loop immunity: a non-settling update is stopped once, nested or not ----
{
    // A probe that multiplies would hang the page; past STOP the handlers go quiet
    const STOP = 2e6;
    let mode = 'off', calls = 0;
    defineComponent('r6-l-c', class extends Component {
        static props = { n: 0 };
        propsChanged() {
            calls++; if (calls > STOP) mode = 'off';
            if (mode === 'echo' || mode === 'parent-sync') this.dispatchEvent(new CustomEvent('bump', { bubbles: true }));
            else if (mode === 'child-sync') flushSync(() => { this.parentElement.flip(); });
        }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('r6-l-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        flip() { this.state.n = this.state.n === 1 ? 2 : 1; }
        bump() { if (mode === 'parent-sync') flushSync(() => this.flip()); else this.flip(); }
        template() { return html`<r6-l-c n="${this.state.n}" on-bump="bump"></r6-l-c>`; }
    });

    const run = async (m) => {
        const p = mount('r6-l-p'); await settle();
        const oe = console.error; const lines = []; console.error = (...a) => { lines.push(String(a[0])); };
        const werrs = []; const h = (e) => { werrs.push(String(e.message)); e.preventDefault(); }; window.addEventListener('error', h);
        const orig = window.requestAnimationFrame; let rafs = 0;
        window.requestAnimationFrame = (cb) => { rafs++; return orig.call(window, cb); };
        calls = 0; mode = m; const t0 = performance.now();
        try { p.state.n = 1; } catch (e) { werrs.push('sync:' + e.message); }
        const isStop = (l) => l.includes('loop stopped');
        while (!lines.some(isStop) && performance.now() - t0 < 3000) await new Promise(r => setTimeout(r, 10));
        await new Promise(r => setTimeout(r, 0));   // the stop's timer throw
        const first = calls, ms = Math.round(performance.now() - t0), per = [];
        for (let f = 0; f < 3; f++) { const c0 = calls; await new Promise(r => orig.call(window, () => setTimeout(r, 0))); per.push(calls - c0); }
        const stopped = mode === 'off'; mode = 'off';
        window.requestAnimationFrame = orig; console.error = oe;
        await settle(); window.removeEventListener('error', h); p.remove();
        return { first, ms, per, stopped, werrs, lines };
    };

    describe('review r6: loop immunity', function (it) {
        // The loop yields every 1,000 passes and is stopped at 50,000, across tasks; after the stop
        // nothing runs. A loop through a nested flushSync is finished flat at the nesting limit,
        // which each task's drain logs once.
        for (const m of ['echo', 'parent-sync', 'child-sync']) {
            it(`${m}: a non-settling prop echo is stopped once (none in the next 3 frames, one stop line and one Error on a timer)`, async () => {
                const r = await run(m);
                const msg = JSON.stringify({ ...r, lines: r.lines.filter(l => !l.includes('nested more than')).concat(r.lines.filter(l => l.includes('nested more than')).length + ' nesting lines') });
                assert.ok(!r.stopped, 'multiplied past the safety stop');
                assert.ok(r.ms < 3000, `calls ${r.first}, ${r.ms}ms`);
                assert.deepEqual([r.per, r.werrs.length, r.lines.filter(l => l.includes('loop stopped')).length], [[0, 0, 0], 1, 1], msg);
                assert.ok(r.werrs[0].includes('loop stopped'), msg);
            });
        }
    });
}

// ---- The error rule (D-ERR) and the loop's logged items: C4a, C5b, C7a, C17, D-SELF ----
{
    let boom = new Set(); const seen = [];
    defineComponent('r6-e-c', class extends Component {
        static props = { a: 0, b: 0, tag: '' };
        propsChanged(name, v) { seen.push(`${this.props.tag}.${name}=${v}`); if (boom.has(`${this.props.tag}.${name}`)) throw new Error(`${this.props.tag}.${name} boom`); }
        template() { return html`<s>${this.props.a}/${this.props.b}</s>`; }
    });
    defineComponent('r6-e-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<r6-e-c tag="X" a="${this.state.n}" b="${this.state.n}"></r6-e-c><r6-e-c tag="Y" a="${this.state.n}" b="${this.state.n}"></r6-e-c><i title="${this.state.n}"></i>`; }
    });
    // E7: a write that also opens a when() branch, so the commit happens in the microtask flush
    defineComponent('r6-e-mp', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<r6-e-c tag="M" a="${this.state.n}" b="${this.state.n}"></r6-e-c><i title="${this.state.n}"></i>${when(this.state.n === 1, () => html`<u>open</u>`)}`; }
    });
    // nested: A's handler flushSyncs a write whose commit throws in B
    let nP = null, nCaught = 'unset';
    defineComponent('r6-e-na', class extends Component {
        static props = { x: 0 };
        propsChanged() { if (nP) { try { flushSync(() => { nP.state.b = 1; }); nCaught = 'none'; } catch (e) { nCaught = e.message; } } }
        template() { return html`<s>${this.props.x}</s>`; }
    });
    defineComponent('r6-e-np', class extends Component {
        constructor(p) { super(p); this.state = { a: 0, b: 0 }; }
        template() { return html`<r6-e-na x="${this.state.a}"></r6-e-na><r6-e-c tag="N" a="${this.state.b}"></r6-e-c>`; }
    });
    // C4a: a plain custom element, three bound properties, the first setter throws
    customElements.define('r6-e-raw', class extends HTMLElement {
        set a(v) { if (v === 1) throw new Error('raw.a boom'); } get a() { return 0; }
        set b(v) { this._b = v; } get b() { return this._b; }
        set c(v) { this._c = v; } get c() { return this._c; }
    });
    defineComponent('r6-e-rp', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<r6-e-raw a="${this.state.n}" b="${this.state.n}" c="${this.state.n}"></r6-e-raw>`; }
    });
    // D-SELF
    const sSeen = [];
    defineComponent('r6-e-self', class extends Component {
        static props = { a: 0, b: 0 };
        propsChanged(name, v, old) { sSeen.push(`${name}:${old}->${v}`); if (name === 'a' && v === 1) this.b = 5; }
        template() { return html`<s>${this.props.a}/${this.props.b}</s>`; }
    });
    defineComponent('r6-e-selfp', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<r6-e-self a="${this.state.n}" b="${this.state.n}"></r6-e-self>`; }
    });
    // C7a
    const fSeen = [];
    defineComponent('r6-e-fu', class extends Component {
        static props = { fromUnit: 'x', b: 0 };
        propsChanged(p, v) { fSeen.push(`${p}=${v}(b=${this.props.b})`); }
        template() { return html`<i>${this.props.fromUnit}/${this.props.b}</i>`; }
    });
    defineComponent('r6-e-fup', class extends Component {
        constructor(p) { super(p); this.state = { u: 'km', b: 0 }; }
        template() { return html`<r6-e-fu from-unit="${this.state.u}" b="${this.state.b}"></r6-e-fu>`; }
    });
    // C17
    let c17On = false;
    defineComponent('r6-e-osc-c', class extends Component { static props = { n: 0 }; propsChanged() { if (c17On) this.dispatchEvent(new CustomEvent('echo')); } template() { return html`<i>${this.props.n}</i>`; } });
    defineComponent('r6-e-osc', class extends Component { constructor(p) { super(p); this.state = { n: 0 }; } flip() { this.state.n = this.state.n === 1 ? 2 : 1; } template() { return html`<r6-e-osc-c n="${this.state.n}" on-echo="flip"></r6-e-osc-c>`; } });


    describe('review r6: the error rule and the loop\'s logged items', function (it) {
        it('E1 flushSync: the first error reaches the caller after the work is finished; nothing on a timer', async () => {
            const p = mount('r6-e-p'); await settle(); seen.length = 0; const w = watch();
            boom = new Set(['X.a']); let caught = 'none';
            try { flushSync(() => { p.state.n = 1; }); } catch (e) { caught = e.message; }
            const dom = `Y.a=${p.querySelectorAll('r6-e-c')[1].a} title=${p.querySelector('i').title}`;
            await settle(); boom = new Set(); w.off();
            const got = `caught=${caught} seen=[${seen.join(' ')}] ${dom} onerror=${JSON.stringify(w.errs)}`; p.remove();
            assert.equal(got, 'caught=X.a boom seen=[X.a=1 X.b=1 Y.a=1 Y.b=1] Y.a=1 title=1 onerror=[]');
        });
        it('E2 flushSync, two throwing handlers: the caller gets the first, the second is reported on a timer', async () => {
            const p = mount('r6-e-p'); await settle(); seen.length = 0; const w = watch();
            boom = new Set(['X.a', 'Y.b']); let caught = 'none';
            try { flushSync(() => { p.state.n = 1; }); } catch (e) { caught = e.message; }
            await settle(); boom = new Set(); w.off();
            const got = `caught=${caught} seen=[${seen.join(' ')}] onerror=${JSON.stringify(w.errs)}`; p.remove();
            assert.equal(got, 'caught=X.a boom seen=[X.a=1 X.b=1 Y.a=1 Y.b=1] onerror=["Y.b boom"]');
        });
        it('E3 frame commit: every handler still runs, the error is reported once on a timer', async () => {
            const p = mount('r6-e-p'); await settle(); seen.length = 0; const w = watch();
            boom = new Set(['X.a']); p.state.n = 1; await settle(); boom = new Set(); w.off();
            const got = `seen=[${seen.join(' ')}] onerror=${JSON.stringify(w.errs)}`; p.remove();
            assert.equal(got, 'seen=[X.a=1 X.b=1 Y.a=1 Y.b=1] onerror=["X.a boom"]');
        });
        it('E4 a flushSync inside a propsChanged gets its own commit\'s error, and it is not reported twice', async () => {
            const p = mount('r6-e-np'); await settle(); seen.length = 0; const w = watch();
            nP = p; nCaught = 'unset'; boom = new Set(['N.a']); p.state.a = 1; await settle(); nP = null; boom = new Set(); w.off();
            const got = `inner-caught=${nCaught} onerror=${JSON.stringify(w.errs)}`; p.remove();
            assert.equal(got, 'inner-caught=N.a boom onerror=[]');
        });
        it('E5 setProps: the other props\' handlers run, then the first error is thrown to the caller', async () => {
            const c = mount('r6-e-c'); c.tag = 'S'; await settle(); seen.length = 0; const w = watch();
            boom = new Set(['S.a']); let caught = 'none';
            try { c.setProps({ a: 1, b: 1 }); } catch (e) { caught = e.message; }
            await settle(); boom = new Set(); w.off();
            const got = `caught=${caught} seen=[${seen.join(' ')}] onerror=${JSON.stringify(w.errs)}`; c.remove();
            assert.equal(got, 'caught=S.a boom seen=[S.a=1 S.b=1] onerror=[]');
        });
        it('E6 await nextRender(): resolves with the DOM current; the error is reported on a timer', async () => {
            const p = mount('r6-e-p'); await settle(); seen.length = 0; const w = watch();
            boom = new Set(['X.a']); p.state.n = 1;
            const r = await Promise.race([nextRender().then(() => 'resolved', (e) => 'rejected:' + e.message), new Promise(res => setTimeout(() => res('pending-after-300ms'), 300))]);
            const dom = `Y.a=${p.querySelectorAll('r6-e-c')[1].a}`;
            await settle(); boom = new Set(); w.off();
            const got = `${r} ${dom} seen=[${seen.join(' ')}] onerror=${JSON.stringify(w.errs)}`; p.remove();
            assert.equal(got, 'resolved Y.a=1 seen=[X.a=1 X.b=1 Y.a=1 Y.b=1] onerror=["X.a boom"]');
        });
        it('E7 a commit run inside the microtask flush (new elements were created) has no asker: reported on a timer, the work finished', async () => {
            // The branch opening with the write makes the renderer commit at the end of
            // the effect flush instead of at the frame (commitDeferredUpdates)
            const p = mount('r6-e-mp'); await settle(); seen.length = 0; const w = watch();
            boom = new Set(['M.a']); p.state.n = 1;
            await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
            const early = `seen=[${seen.join(' ')}] title=${p.querySelector('i').title}`;
            await settle(); boom = new Set(); w.off(); p.remove();
            assert.equal(`${early} onerror=${JSON.stringify(w.errs)}`, 'seen=[M.a=1 M.b=1] title=1 onerror=["M.a boom"]');
        });
        it('C4a one throwing write does not skip the element\'s other writes', async () => {
            const p = mount('r6-e-rp'); await settle(); const w = watch();
            p.state.n = 1; await settle(); w.off();
            const raw = p.querySelector('r6-e-raw'); const got = `b=${raw.b} c=${raw.c} onerror=${JSON.stringify(w.errs)}`; p.remove();
            assert.equal(got, 'b=1 c=1 onerror=["raw.a boom"]');
        });
        it('C5b a handler that disconnects its element: the batch\'s remaining calls are dropped', () => {
            const seenR = [];
            defineComponent('r6-e-rm', class extends Component {
                static props = { a: 0, b: 0 };
                propsChanged(name) { seenR.push([name, this.isConnected]); if (name === 'a') this.remove(); }
                template() { return html`<b>child</b>`; }
            });
            const el = mount('r6-e-rm'); el.setProps({ a: 1, b: 1 });
            flushSync(() => {});   // settle model: delivered after mounted(); flushSync() settles it at once
            assert.deepEqual(seenR, [['a', true]]);
        });
        it('D-SELF a queued call whose prop the component changed since is skipped', async () => {
            const p = mount('r6-e-selfp'); await settle(); sSeen.length = 0;
            p.state.n = 1; await settle();
            const got = `calls=[${sSeen.join(' ')}] b=${p.querySelector('r6-e-self').b}`; p.remove();
            assert.equal(got, 'calls=[a:0->1 b:1->5] b=5');
        });
        it('C7a a prop bound by its kebab attribute name joins the batch (the lowercase form binds nothing since 1.4)', async () => {
            const p = mount('r6-e-fup'); await settle(); fSeen.length = 0;
            p.state.u = 'mi'; p.state.b = 1; await settle();
            const got = fSeen.join(' '); p.remove();
            assert.equal(got, 'fromUnit=mi(b=1) b=1(b=1)');
        });
        // the stop is never thrown to a flushSync() caller: it goes on a timer
        it('C17 flushRenders used as an event listener: the stop is not thrown to it, logged once, one Error on a timer', async () => {
            const p = mount('r6-e-osc'); await settle();
            const oe = console.error; const msgs = []; console.error = (...a) => msgs.push(String(a[0]));
            const w = watch();
            let threw = null;
            c17On = true; p.state.n = 1;
            try { flushRenders(new Event('click')); } catch (e) { threw = e.message; }
            const t0 = performance.now();
            while (!msgs.some(m => m.includes('loop stopped')) && performance.now() - t0 < 3000) await new Promise(r => setTimeout(r, 10));
            c17On = false;
            await settle(); console.error = oe; w.off(); p.remove();
            assert.equal(threw, null, 'threw: ' + threw);
            assert.equal(msgs.filter(m => m.includes('loop stopped')).length, 1, msgs.join(' | '));
            assert.equal(w.errs.filter(m => m.includes('loop stopped')).length, 1, w.errs.join(' | '));
        });
    });
}

// ---- Ordered writes: a flushSync() inside propsChanged during a commit (D-SWAP part 1) ----
{
    // O1 - Fable F2 / A1: one queued name on the waiting sibling
    let o1P = null; const o1Seen = [];
    defineComponent('r6-o1-a', class extends Component {
        static props = { x: 0 };
        propsChanged(name, v) { o1Seen.push(`A.x=${v}`); if (v === 1 && o1P) { o1Seen.push('flushSync>'); flushSync(() => { o1P.state.b = 99; }); o1Seen.push('<flushSync'); } }
        template() { return html`<s>${this.props.x}</s>`; }
    });
    defineComponent('r6-o1-b', class extends Component {
        static props = { y: 0 };
        propsChanged(name, v) { o1Seen.push(`B.y=${v}`); }
        template() { return html`<b>${this.props.y}</b>`; }
    });
    defineComponent('r6-o1-p', class extends Component {
        constructor(p) { super(p); this.state = { a: 0, b: 0 }; }
        template() { return html`<r6-o1-a x="${this.state.a}"></r6-o1-a><r6-o1-b y="${this.state.b}"></r6-o1-b><i title="${this.state.b}"></i>`; }
    });
    // O2 - xhigh F1: the waiting sibling has two queued names (a D2 batch); the nested flush re-writes one
    let o2P = null; const o2Seen = [];
    defineComponent('r6-o2-a', class extends Component {
        static props = { v: 0 };
        propsChanged(name, v) { if (v === 1 && o2P) { o2Seen.push('flushSync>'); flushSync(() => { o2P.state.w = 10; }); o2Seen.push('<flushSync'); } }
        template() { return html`<s>${this.props.v}</s>`; }
    });
    defineComponent('r6-o2-b', class extends Component {
        static props = { v: 0, w: 0 };
        propsChanged(name, v) { o2Seen.push(`B.${name}=${v}(v=${this.props.v},w=${this.props.w})`); }
        template() { return html`<b>${this.props.w}</b>`; }
    });
    defineComponent('r6-o2-p', class extends Component {
        constructor(p) { super(p); this.state = { v: 0, w: 0 }; }
        template() { return html`<r6-o2-a v="${this.state.v}"></r6-o2-a><r6-o2-b v="${this.state.v}" w="${this.state.w}"></r6-o2-b>`; }
    });
    // O3 - a non-VDX custom element whose setter flushSyncs a write to its own later attribute
    let o3P = null; const o3Seen = [];
    customElements.define('r6-o3-raw', class extends HTMLElement {
        set a(v) { this._a = v; if (v === 1 && o3P) flushSync(() => { o3P.state.b = 9; }); } get a() { return this._a; }
        set b(v) { this._b = v; o3Seen.push(`b=${v}`); } get b() { return this._b; }
    });
    defineComponent('r6-o3-p', class extends Component {
        constructor(p) { super(p); this.state = { a: 0, b: 0 }; }
        template() { return html`<r6-o3-raw a="${this.state.a}" b="${this.state.b}"></r6-o3-raw>`; }
    });
    // O4 - 3000 siblings; each handler writes shared parent state (settling) and flushSyncs: order, batch, depth
    let o4P = null; let o4Torn = 0, o4Calls = 0;
    defineComponent('r6-o4-c', class extends Component {
        static props = { v: 0, w: 0 };
        propsChanged(name) { o4Calls++; if (name === 'w' && this.props.v !== 1) o4Torn++; if (o4P) flushSync(() => { o4P.state.w = 7; }); }
        template() { return html`<b>${this.props.v}/${this.props.w}</b>`; }
    });
    defineComponent('r6-o4-p', class extends Component {
        constructor(p) { super(p); this.state = { v: 0, w: 0, rows: Array.from({ length: 3000 }, (_, i) => i) }; }
        template() { return html`<div>${each(this.state.rows, () => html`<r6-o4-c v="${this.state.v}" w="${this.state.w}"></r6-o4-c>`)}</div>`; }
    });

    describe('review r6: a later write is never overwritten by an earlier one (O1, step 1.4)', function (it) {
        it('O1 one name: the sibling prop and the native attribute end at the state value; B is told once', async () => {
            const p = mount('r6-o1-p'); await settle(); o1P = p; o1Seen.length = 0;
            p.state.a = 1; p.state.b = 1; await settle(); await settle();
            const got = `state.b=${p.state.b} B.y=${p.querySelector('r6-o1-b').y} B.text=${p.querySelector('b').textContent} i.title=${p.querySelector('i').title} | ${o1Seen.join(' ')}`; o1P = null; p.remove();
            assert.equal(got, 'state.b=99 B.y=99 B.text=99 i.title=99 | A.x=1 flushSync> B.y=99 <flushSync');
        });
        it('O2 a batch: the re-written prop ends current, and its propsChanged sees the same render\'s other prop', async () => {
            const p = mount('r6-o2-p'); await settle(); o2P = p; o2Seen.length = 0;
            p.state.v = 1; p.state.w = 5; await settle(); await settle();
            const b = p.querySelector('r6-o2-b');
            const got = `state.w=${p.state.w} B.w=${b.w} text=${b.querySelector('b').textContent} | ${o2Seen.join(' ')}`;
            const fin = `state.w=${p.state.w} B.w=${b.w} text=${b.querySelector('b').textContent}`; o2P = null; p.remove();
            assert.equal(fin, 'state.w=10 B.w=10 text=10', got);
            const wCalls = o2Seen.filter(s => s.startsWith('B.w='));
            assert.equal(wCalls.join(' '), 'B.w=10(v=1,w=10)', got);
        });
        it('O3 a plain custom element: a setter that flushSyncs a write to its own later attribute', async () => {
            const p = mount('r6-o3-p'); await settle(); o3P = p; o3Seen.length = 0;
            p.state.a = 1; p.state.b = 1; await settle(); await settle();
            const got = `state.b=${p.state.b} raw.b=${p.querySelector('r6-o3-raw').b} | ${o3Seen.join(' ')}`;
            const fin = `state.b=${p.state.b} raw.b=${p.querySelector('r6-o3-raw').b}`; o3P = null; p.remove();
            assert.equal(fin, 'state.b=9 raw.b=9', got);
        });
        it('O4 3000 siblings writing shared state and flushSyncing: no overflow, no spin, no torn batch, all current', async () => {
            const p = mount('r6-o4-p'); await settle();
            const errs = []; const h = (e) => { errs.push(String(e.message).slice(0, 60)); e.preventDefault(); }; window.addEventListener('error', h);
            const orig = console.error; let spins = 0; console.error = (...a) => { if (/still not quiet|nested more than/.test(String(a[0]))) spins++; else orig(...a); };
            o4P = p; o4Torn = 0; o4Calls = 0; p.state.v = 1; await settle(); await settle();
            console.error = orig; window.removeEventListener('error', h);
            const stale = [...p.querySelectorAll('r6-o4-c')].filter(c => c.v !== 1 || c.w !== 7 || c.querySelector('b').textContent !== '1/7').length;
            const got = `errors=${JSON.stringify(errs.slice(0, 1))} spins=${spins} torn=${o4Torn} stale=${stale} calls=${o4Calls}`; o4P = null; p.remove();
            assert.equal(`errors=${JSON.stringify(errs.slice(0, 1))} spins=${spins} torn=${o4Torn} stale=${stale}`, 'errors=[] spins=0 torn=0 stale=0', got);
        });
    });
}

// ---- A converging cascade: N siblings, each raising shared state and flushSyncing (D-SWAP part 2) ----
{
    let P = null;
    defineComponent('r6-cs-c', class extends Component {
        static props = { v: 0, w: 0, i: 0 };
        propsChanged() { if (P) flushSync(() => { P.state.w = Math.max(P.state.w, Number(this.props.i)); }); }
        template() { return html`<b>${this.props.w}</b>`; }
    });
    defineComponent('r6-cs-p', class extends Component {
        static props = { n: 0 };
        constructor(p) { super(p); this.state = { v: 0, w: 0, rows: Array.from({ length: Number(p.n) }, (_, i) => i) }; }
        template() { return html`<div>${each(this.state.rows, (i) => html`<r6-cs-c i="${i}" v="${this.state.v}" w="${this.state.w}"></r6-cs-c>`)}</div>`; }
    });
    const cascade = async (n) => {
        const p = document.createElement('r6-cs-p'); p.n = n; document.body.appendChild(p); await settle();
        const errs = []; const h = (e) => { errs.push(String(e.message)); e.preventDefault(); }; window.addEventListener('error', h);
        const oe = console.error; const lines = []; console.error = (...a) => lines.push(String(a[0]));
        const done = () => [...p.querySelectorAll('r6-cs-c')].every(c => c.v === 1 && c.w === n - 1 && c.querySelector('b').textContent === String(n - 1));
        // current at the first frame callback after the write, before it paints (1.3: the
        // commit is a microtask, and the nesting limit finishes the work flat)
        let atFrame = null; requestAnimationFrame(() => { atFrame = done(); });
        P = p; p.state.v = 1;
        await new Promise(r => setTimeout(r, 0)); const atTask = done();
        while (atFrame === null) await new Promise(r => setTimeout(r, 0));
        console.error = oe; window.removeEventListener('error', h); P = null;
        p.remove(); await settle();
        return { atTask, atFrame, errs, lines };
    };
    describe('review r6: a converging cascade of nested flushSyncs', function (it) {
        it('8 siblings: current after one task and at the first frame, no error', async () => {
            const r = await cascade(8);
            assert.deepEqual([r.atTask, r.atFrame, r.errs, r.lines], [true, true, [], []], JSON.stringify(r));
        });
        it('200 siblings, past the nesting limit: current after one task and at the first frame, exactly one error line', async () => {
            const r = await cascade(200);
            assert.deepEqual([r.atTask, r.atFrame, r.errs, r.lines], [true, true, [], ['[VDX] flushSync: flushSync nested more than 10 deep - finished without nesting further']], JSON.stringify(r));
        });
    });
}

// ---- children=/slots= written as props, in and out of a prop batch (C21) ----
{
    let deps = 0;
    defineComponent('r6-la-c', class extends Component {
        static props = { a: 0 };
        constructor(p) { super(p); this.state = {
            draft: linked(() => `${(this.props.children || []).length}:${this.props.a}`, {
                deps: () => { deps++; return [this.props.children, this.props.a]; },
                keep: (held) => held === `${(this.props.children || []).length}:${this.props.a}` }) }; }
        propsChanged(n, v) { this._seen = (this._seen || '') + `${n}=${v}(kids=${(this.props.children || []).length}) `; }
        template() { return html`<i>x</i>`; }     // does not read the field: only the settle can end it
    });
    defineComponent('r6-la-p', class extends Component {
        constructor(p) { super(p); this.state = { kids: ['k1'], n: 1, m: 0 }; }
        template() { return html`<r6-la-c children="${this.state.kids}" a="${this.state.n}" title="${'t' + this.state.m * 0}"></r6-la-c>`; }
    });
    describe('review r6 C21: children= written as a prop settles with the batch (pins: each row red by a named break)', function (it) {
        it('children + a change together: one settle on the new pair, the draft that stands for it is kept', async () => {
            const p = mount('r6-la-p'); await settle(); const c = p.querySelector('r6-la-c');
            c.state.draft = '2:5';
            p.state.kids = ['a', 'b']; p.state.n = 5;
            await settle();
            const got = `written=${isWritten(c.state, 'draft')} draft=${c.state.draft} seen=${c._seen}`; p.remove();
            assert.equal(got, 'written=true draft=2:5 seen=a=5(kids=2) ');
        });
        it('children alone changes inside a 2-write batch: the settle runs before anything reads the field', async () => {
            const p = mount('r6-la-p'); await settle(); const c = p.querySelector('r6-la-c');
            c.state.draft = 'user'; deps = 0;
            p.state.kids = ['a', 'b', 'c']; p.state.m = 1;     // title re-runs with the same value
            await settle();
            const ran = deps;                                    // before the reads below
            const got = `deps=${ran} written=${isWritten(c.state, 'draft')} draft=${c.state.draft}`; p.remove();
            assert.equal(got, 'deps=1 written=false draft=3:1');
        });
        it('children alone, the only queued write of the render: the settle runs before anything reads the field', async () => {
            const p = mount('r6-la-p'); await settle(); const c = p.querySelector('r6-la-c');
            c.state.draft = 'user'; deps = 0;
            p.state.kids = ['a', 'b', 'c', 'd'];
            await settle();
            const ran = deps;
            const got = `deps=${ran} written=${isWritten(c.state, 'draft')} draft=${c.state.draft}`; p.remove();
            assert.equal(got, 'deps=1 written=false draft=4:1');
        });
        it('children written from outside a render (no batch): the settle runs at the write', async () => {
            const c = mount('r6-la-c'); await settle();
            c.state.draft = 'user'; deps = 0;
            c.children = ['a', 'b'];
            const ran = deps;
            const got = `deps=${ran} written=${isWritten(c.state, 'draft')} draft=${c.state.draft}`; c.remove();
            assert.equal(got, 'deps=1 written=false draft=2:0');
        });
    });
}

// ---- A write from an effect does not subscribe the effect to its own version bump (C15) ----
{
    const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    defineComponent('r6-items', class extends Component { static props = { items: [] }; template() { return html`<b>${this.props.items.length}</b>`; } });
    describe('review r6 C15: a write from an effect does not subscribe the effect to its own version bump', function (it) {
        for (const [name, write] of [
            ['prop write on a mounted component', (ctx) => { ctx.el.items = [...ctx.src.list]; }],
            ['versionedList.touch()', (ctx) => { void ctx.src.list.length; ctx.vl.touch(); }],
            ['versionedList.replace()', (ctx) => { ctx.vl.replace([...ctx.src.list]); }],
            ['versionedList.push()', (ctx) => { ctx.vl.push(ctx.src.list.length); }],
        ]) it(name, async () => {
            const e0 = console.error; const errs = []; console.error = (...a) => errs.push(a.map(String).join(' ').slice(0, 160));
            const el = document.createElement('r6-items'); document.body.appendChild(el); await frame();
            const ctx = { el, src: reactive({ list: [1, 2] }), vl: versionedList([]) };
            let runs = 0; let fx;
            try { fx = createEffect(() => { runs++; write(ctx); }); await frame(); await frame(); }
            finally { console.error = e0; }
            const shown = el.querySelector('b')?.textContent;
            (fx?.dispose || (() => {}))(); el.remove();
            // shown: the component still renders (the loop also disposed its render effect)
            assert.equal(`runs=${runs} errors=${errs.length} shown=${shown}`, `runs=1 errors=0 shown=${name.startsWith('prop') ? 2 : 0}`);
        });
    });
}

// ---- linked() live: the compare runs once the write has propagated (D-LIVE), first run as get() (C9) ----
describe('review r6: linked() live', function (it) {
    it('D-LIVE two getters over one prop: a live compare sees both invalidated, not one', () => {
        defineComponent('r6-live-glitch', class extends Component {
            static props = { n: 0 };
            get left() { return this.props.n; }
            get right() { return this.props.n; }
            constructor(p) { super(p); this.state = { x: linked(() => this.left - this.right, { deps: () => [this.left - this.right], live: true }) }; }
            template() { return html`<b>unused</b>`; }
        });
        const el = mount('r6-live-glitch'); el.state.x = 'mine'; el.n = 1; const got = el.state.x; el.remove();
        assert.equal(got, 'mine');
    });
    it('C9 a held field whose source changed while detached compares at reconnect, as get() does', () => {
        const source = createStore({ v: 'A' });
        defineComponent('r6-live-baseline', class extends Component {
            constructor(p) { super(p); this.state = { x: linked(() => source.state.v, { deps: () => [source.state.v], live: true }) }; }
            template() { return html`<b>unused</b>`; }
        });
        const el = mount('r6-live-baseline'); el.state.x = 'mine'; el.remove(); source.state.v = 'B';
        document.body.appendChild(el); source.state.v = 'A'; const got = el.state.x; el.remove();
        assert.equal(got, 'A');
    });
});
