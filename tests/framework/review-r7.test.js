/**
 * Review round 7 (1.3.0): rows for the plan's items, each added with its item.
 * Record: triage/2026-12-03-v1x-review-r7 (plan.md; the rows began as probes/zz7-* and Appendix A).
 */

import { describe, assert } from './test-runner.js';
import { collectUpdateErrors, reactive, computed, STATE_FIELD } from '../../lib/core/reactivity.js';
import { linked, isWritten } from '../../lib/utils.js';
import { createPropSpec } from '../../lib/core/component-props.js';
import { defineComponent, html, Component, flushSync, nextRender, each, when } from '../../lib/framework.js';
import { untracked, createStore, trackMutations, withoutTracking } from '../../lib/framework.js';
import { createWindowing } from '../../lib/windowing.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
// Window errors (reported on a timer) collected until off(); Firefox prefixes "Error: ", Chromium "Uncaught Error: "
const watch = () => { const errs = []; const h = (e) => { errs.push(e.error ? e.error.message : e.message.replace(/^(Uncaught )?Error: /, '')); e.preventDefault(); }; window.addEventListener('error', h); return { errs, off: () => window.removeEventListener('error', h) }; };

// ---- I2: a nested delivery (setProps, a direct set) keeps its own error scope ----
{
    describe('r7 I2: a delivery\'s later errors go to a timer, not to an enclosing flushSync', function (it) {
        it('notifyProps inside a collector: the caller gets the first, the second goes to a timer', async () => {
            const spec = createPropSpec({ props: { a: 0, b: 0 } });
            const el = { _isMounted: true, props: { a: 1, b: 1 }, propsChanged(k) { throw new Error('r7i2 ' + k); } };
            const w = watch(); let caught = 'none';
            const outer = collectUpdateErrors(() => {
                try { spec.notifyProps(el, [['a', 1, 0], ['b', 1, 0]]); } catch (e) { caught = e.message; }
            }, true);
            await settle(); w.off();
            const got = { caught, outer: outer && outer.error.message, timers: w.errs };
            assert.deepEqual(got, { caught: 'r7i2 a', outer: null, timers: ['r7i2 b'] }, JSON.stringify(got));
        });

        let boom = new Set(), target = null, handlerCatches = true, handlerCaught = 'unset';
        defineComponent('r7-i2-s', class extends Component {
            static props = { a: 0, b: 0 };
            propsChanged(name) { if (boom.has(name)) throw new Error('S.' + name + ' boom'); }
            template() { return html`<s>${this.props.a}/${this.props.b}</s>`; }
        });
        defineComponent('r7-i2-a', class extends Component {
            static props = { x: 0 };
            propsChanged() {
                if (!target) return;
                if (handlerCatches) { try { target.setProps({ a: 1, b: 1 }); handlerCaught = 'none'; } catch (e) { handlerCaught = e.message; } }
                else target.setProps({ a: 1, b: 1 });
            }
            template() { return html`<s>${this.props.x}</s>`; }
        });
        defineComponent('r7-i2-p', class extends Component {
            constructor(p) { super(p); this.state = { a: 0 }; }
            template() { return html`<r7-i2-a x="${this.state.a}"></r7-i2-a>`; }
        });
        const run = async (catches) => {
            const p = mount('r7-i2-p'), s = mount('r7-i2-s'); await settle();
            const w = watch(); boom = new Set(['a', 'b']); target = s; handlerCatches = catches; handlerCaught = 'unset';
            let caught = 'none';
            try { flushSync(() => { p.state.a = 1; }); } catch (e) { caught = e.message; }
            await settle(); boom = new Set(); target = null; w.off(); p.remove(); s.remove();
            return { handlerCaught, caught, timers: w.errs };
        };
        it('setProps in a handler, uncaught: flushSync gets the first error, the second goes to a timer', async () => {
            const got = await run(false);
            assert.deepEqual(got, { handlerCaught: 'unset', caught: 'S.a boom', timers: ['S.b boom'] }, JSON.stringify(got));
        });
        it('setProps in a handler that catches: flushSync gets nothing, the second goes to a timer', async () => {
            const got = await run(true);
            assert.deepEqual(got, { handlerCaught: 'S.a boom', caught: 'none', timers: ['S.b boom'] }, JSON.stringify(got));
        });
    });
}

// ---- D-NEXTRENDER: nextRender's commit is a drain root, capped; it resolves at a stop ----
{
    // A probe that multiplies would hang the page; past STOP the handlers go quiet
    const STOP = 5000;
    let mode = 'off', calls = 0;
    defineComponent('r7-l-c', class extends Component {
        static props = { n: 0 };
        propsChanged() {
            calls++; if (calls > STOP) mode = 'off';
            if (mode === 'echo' || mode === 'parent-sync') this.dispatchEvent(new CustomEvent('bump', { bubbles: true }));
            else if (mode === 'child-sync') flushSync(() => { this.parentElement.flip(); });
        }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('r7-l-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        flip() { this.state.n = this.state.n === 1 ? 2 : 1; }
        bump() { if (mode === 'parent-sync') flushSync(() => this.flip()); else this.flip(); }
        template() { return html`<r7-l-c n="${this.state.n}" on-bump="bump"></r7-l-c>`; }
    });
    const run = async (m) => {
        const p = mount('r7-l-p'); await settle();
        const oe = console.error; const lines = []; console.error = (...a) => { lines.push(String(a[0])); };
        const werrs = []; const h = (e) => { werrs.push(String(e.message)); e.preventDefault(); }; window.addEventListener('error', h);
        const orig = window.requestAnimationFrame; let rafs = 0;
        window.requestAnimationFrame = (cb) => { rafs++; return orig.call(window, cb); };
        calls = 0; mode = m; let callsAtResolve = -1;
        p.state.n = 1;
        nextRender().then(() => { callsAtResolve = calls; });
        const per = []; let last = 0, lastR = 0, lastE = 0;
        for (let f = 0; f < 4; f++) {
            await new Promise(r => orig.call(window, () => setTimeout(r, 0)));
            per.push({ c: calls - last, r: rafs - lastR, e: lines.length - lastE }); last = calls; lastR = rafs; lastE = lines.length;
            if (mode === 'off') break;
        }
        const stopped = mode === 'off'; mode = 'off'; window.requestAnimationFrame = orig; console.error = oe;
        await settle(); window.removeEventListener('error', h); p.remove();
        return { per, stopped, werrs, lines, callsAtResolve };
    };
    describe('r7 D-NEXTRENDER: a loop under an awaited nextRender() is stopped, and nextRender resolves', function (it) {
        const LINE = {
            'echo': '[VDX] nextRender: still not quiet after 50 passes - the rest continues at the next frame',
            'parent-sync': '[VDX] flushSync: flushSync nested more than 10 deep - the rest continues at the next frame',
            'child-sync': '[VDX] flushSync: flushSync nested more than 10 deep - the rest continues at the next frame'
        };
        for (const m of ['echo', 'parent-sync', 'child-sync']) {
            it(`${m}: resolves after <= 50 handler calls, then capped per frame as the frame is`, async () => {
                const { per, stopped, werrs, lines, callsAtResolve } = await run(m);
                assert.ok(!stopped, 'multiplied past the safety stop: ' + JSON.stringify(per));
                assert.ok(callsAtResolve >= 0 && callsAtResolve <= 50, 'calls at resolve ' + callsAtResolve);
                assert.equal(werrs.length, 0, 'window errors: ' + werrs[0]);
                // the first frame also holds the calls before the stop, and nextRender's line
                assert.ok(per[0].c <= 100 && per[0].r <= 4 && per[0].e <= 2, JSON.stringify(per[0]));
                for (const f of per.slice(1)) { assert.ok(f.c <= 50, `calls ${f.c}`); assert.ok(f.r <= 3, `rafs ${f.r}`); assert.equal(f.e, 1, `console.error ${f.e}`); }
                assert.equal(lines[0], LINE[m]);
            });
        }
    });

    // A chain of nested flushSyncs, one level per child: under nextRender the commit is the
    // outermost level, so 11 children hit the nesting limit as under a frame or a flushSync
    let CP = null;
    defineComponent('r7-ch-c', class extends Component {
        static props = { i: 0, n: 0 };
        propsChanged(name) { if (CP && name === 'n') { const i = Number(this.props.i); if (i + 1 < CP.state.vals.length) flushSync(() => { CP.state.vals[i + 1] = this.props.n; }); } }
        template() { return html`<b>${this.props.n}</b>`; }
    });
    defineComponent('r7-ch-p', class extends Component {
        static props = { n: 0 };
        constructor(p) { super(p); const n = Number(p.n); this.state = { vals: Array(n).fill(0), rows: Array.from({ length: n }, (_, i) => i) }; }
        template() { return html`<div>${each(this.state.rows, (i) => html`<r7-ch-c i="${i}" n="${this.state.vals[i]}"></r7-ch-c>`)}</div>`; }
    });
    describe('r7 D-NEXTRENDER x I6: the nesting count includes nextRender\'s commit', function (it) {
        it('a chain of 11 under nextRender logs the nesting line once and ends current', async () => {
            const p = document.createElement('r7-ch-p'); p.n = 11; document.body.appendChild(p); await settle();
            const oe = console.error; const lines = []; console.error = (...a) => lines.push(String(a[0]));
            const done = () => [...p.querySelectorAll('r7-ch-c')].every(c => c.n === 1 && c.querySelector('b').textContent === '1');
            CP = p;
            p.state.vals[0] = 1; await nextRender();
            let frames = 0; while (!done() && frames < 20) { await settle(); frames++; }
            console.error = oe; CP = null; const ok = done(); p.remove();
            assert.ok(ok && lines.length === 1, JSON.stringify({ ok, lines }));
        });
    });

    // Pin (green on 18a2200): a branch opened at nextRender's commit is mounted, with its
    // mounted() write, when nextRender resolves. Red when the commit runs as a full drain
    // (flushAll) - the shape plan step 1.2 did not adopt for this reason.
    defineComponent('r7-nr-leaf', class extends Component {
        constructor(p) { super(p); this.state = { m: 'pre' }; }
        mounted() { this.state.m = 'mounted'; }
        template() { return html`<i class="leaf">${this.state.m}</i>`; }
    });
    defineComponent('r7-nr-kid-when', class extends Component {
        static props = { open: false };
        template() { return html`<p>${when(this.props.open, () => html`<r7-nr-leaf></r7-nr-leaf>`)}</p>`; }
    });
    defineComponent('r7-nr-kid-whole', class extends Component {
        static props = { open: false };
        template() { return this.props.open ? html`<r7-nr-leaf></r7-nr-leaf>` : html`<b>closed</b>`; }
    });
    defineComponent('r7-nr-par-when', class extends Component {
        constructor(p) { super(p); this.state = { open: false }; }
        template() { return html`<r7-nr-kid-when open="${this.state.open}"></r7-nr-kid-when>`; }
    });
    defineComponent('r7-nr-par-whole', class extends Component {
        constructor(p) { super(p); this.state = { open: false }; }
        template() { return html`<r7-nr-kid-whole open="${this.state.open}"></r7-nr-kid-whole>`; }
    });
    describe('r7 D-NEXTRENDER pin: a branch opened at the commit is mounted at resolve', function (it) {
        for (const kind of ['when', 'whole']) {
            it(kind + ': the new component\'s mounted() write is in the DOM when nextRender resolves', async () => {
                const el = mount('r7-nr-par-' + kind); await settle();
                el.state.open = true;
                await nextRender();
                const leaf = el.querySelector('.leaf');
                const got = leaf ? leaf.textContent : 'no leaf';
                el.remove();
                assert.equal(got, 'mounted');
            });
        }
    });
}

// ---- D-ERRSCOPE keep: windowing's two flushSync calls finish their own work, then rethrow ----
{
    defineComponent('r7-w-bad-c', class extends Component {
        static props = { n: 0 };
        propsChanged() { throw new Error('row bug'); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('r7-w-bad-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<r7-w-bad-c n="${this.state.n}"></r7-w-bad-c>`; }
    });
    let seq = 0;
    const list = (ranges) => {
        const tag = 'r7-w-list-' + (++seq);
        defineComponent(tag, class extends Component {
            constructor(p) {
                super(p);
                this.win = createWindowing(this, { itemHeight: 50, buffer: 0, count: () => 200, fallbackHeight: 200,
                    onRange: (s, e) => ranges.push(s + '-' + e) });
                this.state = { items: untracked(Array.from({ length: 200 }, (_, i) => i)) };
            }
            unmounted() { this.win.destroy(); }
            template() {
                const w = this.win;
                return html`<div style="height:${w.totalHeight}px"></div><div style="transform:translateY(${w.offsetY}px)">${w.visibleStart}-${w.visibleEnd}</div>`;
            }
        });
        const el = document.createElement(tag);
        el.style.cssText = 'display:block;height:200px;overflow-y:auto;position:relative;';
        document.body.appendChild(el);
        return el;
    };
    // an unrelated component's throwing propsChanged waits for the drain
    const pendingError = async () => {
        const p = mount('r7-w-bad-p'); await settle();
        p.state.n = 1; await Promise.resolve(); await Promise.resolve();
        return p;
    };
    describe('r7 D-ERRSCOPE keep: windowing finishes its own work', function (it) {
        it('refresh(): onRange runs for the new range, in the call, though flushSync threw', async () => {
            const ranges = [];
            const el = list(ranges); await settle();
            ranges.length = 0;
            const w = watch();
            const bad = await pendingError();
            el.scrollTop = 1000;
            let threw = null;
            try { el.win.refresh(); } catch (e) { threw = e.message; }
            const sync = ranges.slice();
            await settle(); w.off();
            const start = el.win.visibleStart;
            el.remove(); bad.remove();
            assert.ok(threw === 'row bug' && sync.length > 0 && start > 0, JSON.stringify({ threw, sync, ranges, start }));
        });
        it('scrollToIndex(): scrolls though flushSync threw', async () => {
            const el = list([]); await settle();
            const w = watch();
            const bad = await pendingError();
            let threw = null;
            try { el.win.scrollToIndex(20); } catch (e) { threw = e.message; }
            await settle(); w.off();
            const top = el.scrollTop;
            el.remove(); bad.remove();
            assert.ok(threw === 'row bug' && top > 0, JSON.stringify({ threw, scrollTop: top }));
        });
    });
}

// ---- D-LIVE: a live compare runs once per proxy mutation, after all of its triggers ----
{
    const host = { mounted: () => true, track() {}, onProps() {}, onConnect() {} };
    let n = 0;
    function held(initial, left, right, write) {
        const store = createStore(initial), tag = `r7-le-held-${n++}`;
        defineComponent(tag, class extends Component {
            get l() { return left(store.state); }
            get r() { return right(store.state); }
            constructor(p) { super(p); this.state = { x: linked(() => this.l - this.r, { live: true }) }; }
            template() { return html`<b>unused</b>`; }
        });
        const el = mount(tag); el.state.x = 'mine'; write(store.state); const got = el.state.x; el.remove();
        return got;
    }
    describe('r7 D-LIVE: one barrier per proxy mutation', function (it) {
        it('adding a key under a held value whose followed result does not change (Codex F1)', () => {
            const s = reactive({}), item = computed(() => s.x ?? 0), count = computed(() => Object.keys(s).length), raw = {};
            linked(() => item.get() - count.get(), { live: true })[STATE_FIELD](raw, 'v', host);
            raw.v = 99; s.x = 1;
            assert.deepEqual([raw.v, isWritten(raw, 'v'), item.get() - count.get()], [99, true, 0]);
        });
        it('adding a key (key, then ITERATE_KEY) keeps a value whose followed result did not change', () => {
            assert.equal(held({ o: {} }, (s) => s.o.x ?? 0, (s) => Object.keys(s.o).length, (s) => { s.o.x = 1; }), 'mine');
        });
        it('deleting a key (key, then ITERATE_KEY) keeps it', () => {
            assert.equal(held({ o: { x: 1 } }, (s) => s.o.x ?? 0, (s) => Object.keys(s.o).length, (s) => { delete s.o.x; }), 'mine');
        });
        it('push (length, then MUTATION_VERSION) keeps it', () => {
            assert.equal(held({ a: [1] }, (s) => s.a.length, (s) => (trackMutations(s.a), withoutTracking(() => s.a.length)), (s) => { s.a.push(2); }), 'mine');
        });
        it('an index write (length, then MUTATION_VERSION) keeps it', () => {
            assert.equal(held({ a: [1] }, (s) => s.a[0], (s) => (trackMutations(s.a), withoutTracking(() => s.a[0])), (s) => { s.a[0] = 5; }), 'mine');
        });
        it('a key add that really changes the followed result still ends the held value', () => {
            assert.equal(held({ o: {} }, (s) => Object.keys(s.o).length, () => 0, (s) => { s.o.y = 1; }), 1);
        });
        // Pin, a known limit (CHANGELOG `live`; BACKLOG 1.4, the wider set-trap bracket): writing
        // another linked() field is several writes, and the compare after the first ends the held
        // value. The 1.4 bracket turns this row red; update it then.
        it('pin: writing a linked() field A that live field B follows through two computeds still ends B', () => {
            const raw = {};
            linked(() => 0)[STATE_FIELD](raw, 'a', host);
            const st = reactive(raw);
            const c1 = computed(() => st.a), c2 = computed(() => { trackMutations(st); return withoutTracking(() => st.a); });
            const rawB = {};
            linked(() => c1.get() - c2.get(), { live: true })[STATE_FIELD](rawB, 'v', host);
            rawB.v = 99; st.a = 7;
            assert.deepEqual([rawB.v, isWritten(rawB, 'v')], [0, false]);
        });
    });
}
