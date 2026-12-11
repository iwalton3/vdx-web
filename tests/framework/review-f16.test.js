/**
 * Review round 2026-12-04-fable-f16-microtask: the repairs to the 1.3 microtask commit (the
 * stop, mounted() order, x-model's delivery). A row that guards behaviour the candidate already
 * had is red only by a break; the round's spike record names it.
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, each, when, flushSync, createEffect, reactive, flushEffects } from '../../lib/framework.js';
import { createWindowing } from '../../lib/windowing.js';
import { stopNow } from './loop-helpers.js';

const task = () => new Promise(r => setTimeout(r, 0));
const frames = async (n = 3) => { for (let i = 0; i < n; i++) await new Promise(r => requestAnimationFrame(r)); };
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
const until = async (pred, ms = 3000) => { const t0 = performance.now(); while (!pred() && performance.now() - t0 < ms) await new Promise(r => setTimeout(r, 10)); };
const stopLines = (lines) => lines.filter(l => l.startsWith('[VDX] loop stopped')).length;
// console.error lines and uncaught errors while fn runs (and until the returned stop() is called)
function capture() {
    const lines = [], thrown = [], oe = console.error, on = (e) => { lines.push('onerror: ' + e.message); thrown.push(e.error); e.preventDefault(); };
    console.error = (...a) => { lines.push(String(a[0])); };
    window.addEventListener('error', on);
    return { lines, thrown, stop() { console.error = oe; window.removeEventListener('error', on); return lines; } };
}

// I1: finite work - a flushSync() called from inside a running effect flush - is not a pass
// of a loop. The framework's own windowing controller does this (windowing.js countEffect).
{
    const S = reactive({ items: [] });
    defineComponent('f16-col', class extends Component {
        constructor(p) { super(p); this._win = createWindowing(this, { itemHeight: 20, buffer: 2, scrollContainer: 'self', count: () => S.items.length, fallbackHeight: () => 100 }); }
        mounted() { this._win.attach(); }
        unmounted() { this._win.destroy(); }
        template() { const w = this._win; return html`<div class="spacer" style="height:${w.totalHeight}px"></div>
            <div style="transform: translateY(${w.offsetY}px)">${each(S.items.slice(w.visibleStart, w.visibleEnd), it => html`<div class="it" style="height:20px">${it.t}</div>`, it => it.id)}</div>`; }
    });
    defineComponent('f16-cols', class extends Component {
        constructor(p) { super(p); this.state = { ids: [] }; }
        template() { return html`${each(this.state.ids, () => html`<f16-col style="display:block;height:100px;overflow:auto;width:80px;float:left"></f16-col>`, i => i)}`; }
    });
    const W = reactive({ w: 0 });
    defineComponent('f16-row', class extends Component {
        constructor(p) { super(p); this.state = { w: 0 }; }
        mounted() { this._fx = createEffect(() => { const w = W.w; flushSync(() => { this.state.w = w; }); }); }
        unmounted() { this._fx && this._fx.dispose && this._fx.dispose(); }
        template() { return html`<i class="row">${this.state.w}</i>`; }
    });
    defineComponent('f16-rows', class extends Component {
        constructor(p) { super(p); this.state = { ids: [] }; }
        template() { return html`${each(this.state.ids, () => html`<f16-row></f16-row>`, i => i)}`; }
    });
    describe('f16 I1: flushSync inside an effect flush is finite work, not a loop', function (it) {
        for (const N of [60, 120]) it(`${N} windowed lists over one store: one write fills every list, no error line`, async () => {
            S.items = []; const p = mount('f16-cols'); p.state.ids = Array.from({ length: N }, (_, i) => i); await settle();
            const c = capture();
            S.items = Array.from({ length: 500 }, (_, i) => ({ id: i, t: 'r' + i })); await task(); await frames(2);
            const cols = [...p.querySelectorAll('f16-col')];
            const got = { empty: cols.filter(x => x.querySelectorAll('.it').length === 0).length, staleSpacer: cols.filter(x => x.querySelector('.spacer').style.height !== '10000px').length, lines: c.stop().length };
            p.remove(); await settle();
            assert.deepEqual(got, { empty: 0, staleSpacer: 0, lines: 0 });
        });
        for (const N of [60, 400]) it(`${N} components whose own effect calls flushSync: all current, no error line`, async () => {
            W.w = 0; const p = mount('f16-rows'); p.state.ids = Array.from({ length: N }, (_, i) => i); await settle();
            const c = capture();
            W.w = 7; await task(); await frames(2);
            const got = { stale: [...p.querySelectorAll('.row')].filter(r => r.textContent !== '7').length, lines: c.stop().length };
            p.remove(); await settle();
            assert.deepEqual(got, { stale: 0, lines: 0 });
        });
    });
}

// I3 / I5: a loop is stopped however its handlers nest flushSync(); after the stop nothing runs.
{
    let calls = 0, D = 0, depth = 0, after = false, on = false;
    // a restart row's record (restartRow); null otherwise
    let rs = null;
    const restartGate = () => {
        if (!rs) return true;
        if (rs.stopAt.length >= 3) return false;
        if (rs.stopAt.length > rs.restarts.length) rs.restarts.push(calls);
        return true;
    };
    defineComponent('f16-kid', class extends Component {
        static props = { n: 0 };
        propsChanged(name) { if (name === 'n' && on) this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }
        template() { return html`<b class="k">${this.props.n}</b>`; }
    });
    defineComponent('f16-by', class extends Component { static props = { t: '' }; template() { return html`<u class="by">${this.props.t}</u>`; } });
    defineComponent('f16-pg', class extends Component {
        constructor(p) { super(p); this.state = { n: 0, t: 't0' }; }
        bump() {
            if (++calls > 2e6) return;                      // safety stop: the row is red long before
            if (!restartGate()) return;
            if (depth < D) {
                depth++;
                try { flushSync(() => { this.state.n++; }); } finally { depth--; }
                if (after && restartGate()) this.state.n++;  // "then writes again"
            } else this.state.n++;
        }
        template() { return html`<f16-kid n="${this.state.n}" on-bump="bump"></f16-kid><f16-by t="${this.state.t}"></f16-by>`; }
    });
    // zz-n1a (Fable r3): flushSync() nested in a handler that writes again, its child echoing every change
    let n1on = false;
    defineComponent('f16-n1k', class extends Component {
        static props = { n: 0 };
        propsChanged() { if (n1on) this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('f16-n1a', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        bump() { if (++calls > 2e6 || !restartGate()) return; flushSync(() => { this.state.n++; }); if (restartGate()) this.state.n++; }
        template() { return html`<f16-n1k n="${this.state.n}" on-bump="bump"></f16-n1k>`; }
    });
    // A stop disposes nothing and every count starts over, so a handler that writes again after
    // each stop is stopped again on a fresh count. The app here stops writing after its third stop:
    // each of the first two stops is followed by a restart (the first handler call after it), and
    // each restart is stopped
    const restartRow = async (tag, start) => {
        const p = mount(tag); await settle();
        calls = 0;
        const c = capture(), inner = console.error;
        rs = { stopAt: [], restarts: [] };
        console.error = (...a) => { if (String(a[0]).includes('loop stopped')) rs.stopAt.push(calls); inner(...a); };
        try { start(p); await until(() => rs.stopAt.length >= 3, 10000); await frames(3); }
        finally { console.error = inner; }
        const got = { stopAt: rs.stopAt, restarts: rs.restarts, calls }; rs = null;
        on = false; n1on = false; c.stop(); p.remove(); await settle();
        assert.deepEqual({ stops: got.stopAt.length, guard: got.calls < 2e6, restarts: got.restarts.length >= 2 },
            { stops: 3, guard: true, restarts: true }, JSON.stringify(got));
    };
    describe('f16 I3: a loop through nested flushSync() calls', function (it) {
        // Nesting 1 restarts too: the stop is not thrown into the handler's flushSync(), so its
        // write after it runs
        for (const d of [1, 2, 3]) it(`a handler that nests flushSync ${d} deep and writes again: each restart is stopped again; three stops`, async () => {
            D = d; after = true; depth = 0;
            await restartRow('f16-pg', (p) => { on = true; p.state.n++; });
        });
        it('zz-n1a: a handler that nests flushSync once and writes again: each restart is stopped again; three stops', async () => {
            await restartRow('f16-n1a', (p) => { n1on = true; p.state.n++; });
        });
        // E12 (decision log I12): no bound on the nesting; MAX_FLUSH_NESTING flattens it past 10
        it('a handler that nests flushSync without a bound and writes again: each restart is stopped again; three stops', async () => {
            D = Infinity; after = true; depth = 0;
            await restartRow('f16-pg', (p) => { on = true; p.state.n++; });
        });
    });

    // a ring across parents: child i's report makes parent i+1 write (the parents share a store)
    const R = reactive({ m: 1, v0: 0, v1: 0, v2: 0, v3: 0 });
    let ring = false, rcalls = 0;
    defineComponent('f16-rk', class extends Component {
        static props = { v: 0, i: 0 };
        propsChanged(name) { if (name === 'v' && ring) this.dispatchEvent(new CustomEvent('bump', { bubbles: true, detail: this.props.i })); }
        template() { return html`<b class="k">${this.props.v}</b>`; }
    });
    defineComponent('f16-half', class extends Component {
        static props = { i: 0 };
        bump(e) { if (++rcalls > 2e6) return; R['v' + (e.detail + 1) % R.m]++; }
        template() { return html`<f16-rk class="kid" i="${this.props.i}" v="${R['v' + this.props.i]}" on-bump="bump"></f16-rk>`; }
    });
    defineComponent('f16-ring', class extends Component {
        constructor(p) { super(p); this.state = { t: 't0' }; }
        template() { return html`<f16-half i="${0}"></f16-half><f16-half i="${1}"></f16-half><f16-half i="${2}"></f16-half><f16-half i="${3}"></f16-half><i class="txt">${this.state.t}</i>`; }
    });
    const view = (p, M) => [...p.querySelectorAll('.kid')].slice(0, M).map((k, i) => `${R['v' + i]}/${k.props.v}/${k.querySelector('.k').textContent}`);
    describe('f16 I5: a ring across parents', function (it) {
        for (const M of [2, 4]) it(`a ring of ${M} across parents: stopped once, then quiet`, async () => {
            const p = mount('f16-ring'); R.m = M; await settle();
            const c = capture(); ring = true; rcalls = 0; const t0 = performance.now();
            R.v0++; p.state.t = 'ring' + M;
            await until(() => stopLines(c.lines) > 0); await task();
            const atStop = rcalls, ms = Math.round(performance.now() - t0); await frames(3); ring = false;
            const lines = c.stop();
            const got = { atStop, later: rcalls - atStop, stops: stopLines(lines), errors: lines.filter(l => l.startsWith('onerror') && l.includes('loop stopped')).length };
            p.remove(); await settle();
            assert.ok(atStop < 2e6 && ms < 3000, `calls to the stop: ${got.atStop}, ${ms}ms`);
            assert.deepEqual({ later: got.later, stops: got.stops, errors: got.errors }, { later: 0, stops: 1, errors: 1 });
        });
        // a stop is never thrown to a flushSync() caller: it goes on a timer
        it('the same ring started inside flushSync(): the caller gets no Error; one stop on a timer', async () => {
            const p = mount('f16-ring'); R.m = 2; await settle();
            const c = capture(); ring = true; rcalls = 0;
            let threw = null;
            try { flushSync(() => { R.v0++; }); } catch (e) { threw = e; }
            await until(() => stopLines(c.lines) > 0); await task();
            ring = false; const lines = c.stop(); p.remove(); await settle();
            assert.equal(threw, null, 'thrown to the caller: ' + (threw && threw.message));
            assert.deepEqual([stopLines(lines), lines.filter(l => l.startsWith('onerror') && l.includes('loop stopped')).length], [1, 1], lines.join(' | '));
        });
        // I9's ring-of-1 row (the child not torn by the stop) was removed in round 4: no consistency promise
    });
}

// I4: an x-model'd field that reports from its own propsChanged is a loop like any other:
// it is stopped and logged, it does not overflow the stack inside emitChange.
{
    let calls = 0;
    defineComponent('f16-fld', class extends Component {
        static props = { value: 0 };
        propsChanged(name, v) { if (name !== 'value') return; if (++calls > 2e6) return; this.emitChange(null, v + 1); }
        template() { return html`<span class="v">${this.props.value}</span>`; }
    });
    defineComponent('f16-xm', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<f16-fld x-model="n"></f16-fld>`; }
    });
    describe('f16 I4: an echo through x-model is stopped', function (it) {
        // Waits for the stop, never a fixed time: the "has not settled" console.error comes first
        // (the 10th yield), so a count of [VDX] lines after a fixed wait is 0, 1 or 2 by CPU speed
        it('no stack overflow; one "has not settled" line, then one [VDX] stop line; no emit after it', async () => {
            const p = mount('f16-xm'); await settle();
            const c = capture(); calls = 0;
            p.state.n = 1;
            await until(() => stopLines(c.lines) > 0, 10000); await task();   // the Error is on a timer
            const atStop = calls; await frames(3);
            const lines = c.stop(), got = { calls: atStop, later: calls - atStop, overflow: lines.some(l => /call stack/i.test(l)), stops: stopLines(lines),
                errors: c.thrown.filter(e => e instanceof Error && e.message.includes('loop stopped')).length,
                // the escalation is logged once, before the stop (loop-breaker.js defer())
                settled: lines.filter(l => l.includes('has not settled after')).length,
                settledFirst: lines.findIndex(l => l.includes('has not settled after')) < lines.findIndex(l => l.includes('loop stopped')) };
            calls = 3e6; p.remove(); await settle();
            assert.deepEqual({ later: got.later, overflow: got.overflow, stops: got.stops, errors: got.errors, settled: got.settled, settledFirst: got.settledFirst },
                { later: 0, overflow: false, stops: 1, errors: 1, settled: 1, settledFirst: true },
                JSON.stringify(got) + ' ' + JSON.stringify(lines.map(l => l.slice(0, 60))));
            assert.ok(got.calls < 2e6, `calls: ${got.calls}`);
        });
    });
}

// I2: mounted() runs after the commit of the render that connected the component - writes
// the same render made to elements that already existed (the wrapper's class) are applied.
{
    const st = document.createElement('style'); st.textContent = '.f16-panel { display: none; } .f16-panel.open { display: block; }'; document.head.append(st);
    let seen = null, heights = [];
    defineComponent('f16-ed', class extends Component {
        mounted() { const i = this.querySelector('input'); i.focus();
            seen = { width: this.firstElementChild.offsetWidth, focused: document.activeElement === i, display: getComputedStyle(this.parentElement).display }; }
        template() { return html`<div style="width:200px"><input></div>`; }
    });
    defineComponent('f16-r', class extends Component {
        mounted() { heights.push(this.parentElement.style.height); }
        template() { return html`<i>r</i>`; }
    });
    defineComponent('f16-mp', class extends Component {
        constructor(p) { super(p); this.state = { open: false, n: 0 }; }
        template() { return html`<div class="f16-panel ${this.state.open ? 'open' : ''}">${when(this.state.open, () => html`<f16-ed></f16-ed>`)}</div>
            <div class="list" style="height:${this.state.n * 20}px">${each(Array.from({ length: this.state.n }, (_, i) => i), () => html`<f16-r></f16-r>`, i => i)}</div>`; }
    });
    describe('f16 I2: mounted() sees its render committed', function (it) {
        it('a child revealed by the write that reveals its container can measure and focus in mounted()', async () => {
            const p = mount('f16-mp'); await settle(); seen = null;
            p.state.open = true; await task(); await frames(2);
            const got = { ...seen, focusedAfter: document.activeElement === p.querySelector('f16-ed input') };
            p.remove(); await settle();
            assert.deepEqual(got, { width: 200, focused: true, display: 'block', focusedAfter: true });
        });
        it('rows added by the write that resizes their container see the new height in mounted()', async () => {
            const p = mount('f16-mp'); await settle(); heights = [];
            p.state.n = 3; await task(); await frames(2);
            p.remove(); await settle();
            assert.deepEqual(heights, ['60px', '60px', '60px']);
        });
    });
}

// Finite work earlier leaves nothing behind for a later loop: its counts end with its window.
{
    const S2 = reactive({ items: [] });
    defineComponent('f16-col2', class extends Component {
        constructor(p) { super(p); this._win = createWindowing(this, { itemHeight: 20, buffer: 2, scrollContainer: 'self', count: () => S2.items.length, fallbackHeight: () => 100 }); }
        mounted() { this._win.attach(); }
        unmounted() { this._win.destroy(); }
        template() { const w = this._win; return html`<div style="height:${w.totalHeight}px"></div>${each(S2.items.slice(w.visibleStart, w.visibleEnd), it => html`<div class="it" style="height:20px">${it.t}</div>`, it => it.id)}`; }
    });
    let echo = false, ecalls = 0;
    defineComponent('f16-ek', class extends Component {
        static props = { n: 0 };
        propsChanged() { if (echo) this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }
        template() { return html`<b>${this.props.n}</b>`; }
    });
    defineComponent('f16-after', class extends Component {
        constructor(p) { super(p); this.state = { n: 0, ids: [] }; }
        bump() { if (++ecalls > 2e6) return; this.state.n++; }
        template() { return html`<f16-ek n="${this.state.n}" on-bump="bump"></f16-ek>${each(this.state.ids, () => html`<f16-col2 style="display:block;height:100px;overflow:auto"></f16-col2>`, i => i)}`; }
    });
    describe('f16: counts do not outlive their window', function (it) {
        it('60 windowed lists fill, then an echo: the echo is stopped once', async () => {
            S2.items = []; const p = mount('f16-after'); p.state.ids = Array.from({ length: 60 }, (_, i) => i); await settle();
            S2.items = Array.from({ length: 500 }, (_, i) => ({ id: i, t: 'r' + i })); await settle();
            const c = capture(); echo = true; ecalls = 0; const t0 = performance.now();
            p.state.n++; await until(() => stopLines(c.lines) > 0); const ms = Math.round(performance.now() - t0); await frames(2); echo = false;
            const lines = c.stop();
            const got = { stopped: ecalls < 2e6, bounded: ms < 3000, named: stopLines(lines) };
            p.remove(); await settle();
            assert.deepEqual(got, { stopped: true, bounded: true, named: 1 }, `${ecalls} calls, ${ms}ms`);
        });
    });
}

// I10: a native value is written by the commit. Code that reads the box one microtask after
// the write sees the old text; after `await nextRender()` it is current (CHANGELOG 1.3, item 10).
{
    defineComponent('f16-nat', class extends Component {
        constructor(p) { super(p); this.state = { t: 'zz' }; }
        template() { return html`<input value="${this.state.t}">`; }
    });
    describe('f16 I10: when a native value is written', function (it) {
        it('one microtask after the write: the old text; after await nextRender(): the new', async () => {
            const p = mount('f16-nat'); await settle(); const box = p.querySelector('input');
            p.state.t = ''; await Promise.resolve(); const early = box.value;
            await p.nextRender(); const late = box.value;
            const got = { early, late };
            p.remove(); await settle();
            assert.deepEqual(got, { early: 'zz', late: '' });
        });
    });
}

// S-STOP 6: who is told, at a shape the first pass did not run.
// A ring across two parents (not contained to one component) whose handler nests flushSync once.
{
    const Q = reactive({ v0: 0, v1: 0, s: 's0', after: 'a0' });
    let on = false, calls = 0, nest = false, inside = false, onUnwind = null;
    defineComponent('f16-qk', class extends Component {
        static props = { v: 0, i: 0 };
        propsChanged(name) { if (name === 'v' && on) this.dispatchEvent(new CustomEvent('bump', { bubbles: true, detail: this.props.i })); }
        template() { return html`<b class="k">${this.props.v}</b>`; }
    });
    defineComponent('f16-qh', class extends Component {
        static props = { i: 0 };
        bump(e) {
            if (++calls > 2e6) return;
            const w = () => { Q['v' + (e.detail + 1) % 2]++; };
            if (nest && !inside) { inside = true; try { flushSync(w); } catch (err) { if (onUnwind) onUnwind(err); } finally { inside = false; } }
            else w();
        }
        template() { return html`<f16-qk i="${this.props.i}" v="${Q['v' + this.props.i]}" on-bump="bump"></f16-qk>`; }
    });
    defineComponent('f16-qs', class extends Component { static props = { t: '' }; template() { return html`<u class="qs">${this.props.t}</u>`; } });
    // three levels down, so its render runs after the ring's (effects run parents first)
    defineComponent('f16-qd3', class extends Component { template() { return html`<f16-qs class="sib" t="${Q.s}"></f16-qs><f16-qs class="sib" t="${Q.s}"></f16-qs><f16-qs class="aft" t="${Q.after}"></f16-qs>`; } });
    defineComponent('f16-qd2', class extends Component { template() { return html`<f16-qd3></f16-qd3>`; } });
    defineComponent('f16-qd1', class extends Component { template() { return html`<f16-qd2></f16-qd2>`; } });
    defineComponent('f16-qp', class extends Component {
        template() { return html`<f16-qh i="${0}"></f16-qh><f16-qh i="${1}"></f16-qh><f16-qd1></f16-qd1>`; }
    });
    const torn = (p) => [...p.querySelectorAll('f16-qs, f16-qk')].filter(k => String(k.props.t ?? k.props.v) !== k.querySelector('u, b').textContent).map(k => `${k.className}:${k.props.t ?? k.props.v}/${k.querySelector('u, b').textContent}`);
    // S-STOP 11's rows (siblings not torn by a stop) were removed in round 4: no consistency promise

    // S-STOP 6: the windowing controller catches a flushSync error, finishes its own work, rethrows
    const ranges = [];
    defineComponent('f16-wl', class extends Component {
        constructor(p) { super(p); this.state = { items: Array.from({ length: 200 }, (_, i) => i) };
            this.win = createWindowing(this, { itemHeight: 20, buffer: 2, scrollContainer: 'self', count: () => this.state.items.length, fallbackHeight: () => 200, onRange: (s, e) => ranges.push([s, e]) }); }
        mounted() { this.win.attach(); }
        unmounted() { this.win.destroy(); }
        template() { const w = this.win; return html`<div style="height:${w.totalHeight}px;position:relative"><div style="transform:translateY(${w.offsetY}px)">${each(this.state.items.slice(w.visibleStart, w.visibleEnd), i => html`<div style="height:20px">${i}</div>`, i => i)}</div></div>`; }
    });
    describe('f16 S-STOP 6: a stop under the windowing controller', function (it) {
        // a stop is never thrown to a flushSync() caller (refresh() drains with one): a timer
        it('refresh(): onRange still runs for the new range; the stop is not thrown to the caller, one Error on a timer', async () => {
            const qp = mount('f16-qp');
            const el = document.createElement('f16-wl'); el.style.cssText = 'display:block;height:200px;overflow-y:auto'; document.body.append(el);
            await settle(); ranges.length = 0;
            el.scrollTop = 1000;
            const c = capture(); on = true; calls = 0;
            let threw = null;
            Q.v0++;   // the ring starts in the drain refresh() runs
            try { el.win.refresh(); } catch (e) { threw = e.message; }
            const sync = ranges.slice();
            await until(() => stopLines(c.lines) > 0); await task(); on = false;
            await settle(); const lines = c.stop();
            el.remove(); qp.remove(); await settle();
            const errors = lines.filter(l => l.startsWith('onerror') && l.includes('loop stopped')).length;
            assert.ok(threw === null && sync.length > 0 && sync[0][0] > 0 && stopLines(lines) === 1 && errors === 1, JSON.stringify({ threw, sync, stops: stopLines(lines), errors }));
        });
    });
}

// S-MOUNT 5, 10, 11: what moving mounted() behind the commit must keep.
{
    const log = [];
    defineComponent('f16-mc', class extends Component {
        static props = { tag: '', bad: false };
        mounted() { log.push(this.props.tag); if (this.props.bad) throw new Error('mounted bug ' + this.props.tag); }
        template() { return html`<i>${this.props.tag}</i>`; }
    });
    defineComponent('f16-mh', class extends Component {
        constructor(p) { super(p); this.state = { show: false, bad: false, n: 0 }; }
        template() { return html`<b class="n">${this.state.n}</b>${when(this.state.show, () => html`<f16-mc tag="a"></f16-mc><f16-mc tag="b" bad="${this.state.bad}"></f16-mc><f16-mc tag="c"></f16-mc>`)}`; }
    });
    describe('f16 S-MOUNT: mounted() behind the commit keeps its contract', function (it) {
        // flushSync() settles, mounted() included (overnight settle model; cfb75e8 left it to a microtask)
        it('flushSync() runs mounted() before it returns; await nextRender() sees the same', async () => {
            const p = mount('f16-mh'); await settle(); log.length = 0;
            flushSync(() => { p.state.show = true; });
            const inDom = p.querySelectorAll('f16-mc').length, sync = log.slice();
            await p.nextRender();
            const after = log.slice();
            p.remove(); await settle();
            assert.deepEqual({ inDom, sync, after }, { inDom: 3, sync: ['a', 'b', 'c'], after: ['a', 'b', 'c'] });
        });
        it('a throwing mounted() is reported; every other queued hook still runs; nextRender still resolves', async () => {
            const p = mount('f16-mh'); await settle(); log.length = 0;
            const c = capture();
            p.state.bad = true; p.state.show = true;
            const r = await Promise.race([p.nextRender().then(() => 'resolved'), new Promise(res => setTimeout(() => res('hung'), 500))]);
            await settle();
            const lines = c.stop();
            p.remove(); await settle();
            assert.deepEqual({ r, log: log.slice(), reported: lines.filter(l => l.includes('mounted bug b')).length }, { r: 'resolved', log: ['a', 'b', 'c'], reported: 1 });
        });
    });

    // S-MOUNT 11: a whole-template switch in the same write that resizes a wrapper that already existed
    const M = reactive({ mode: 'a', w: 50 });
    let measured = null;
    defineComponent('f16-meas', class extends Component {
        mounted() { measured = this.closest('.f16-wrap').offsetWidth; }
        template() { return html`<i>m</i>`; }
    });
    defineComponent('f16-sw', class extends Component {
        template() { return M.mode === 'a' ? html`<i>a</i>` : html`<f16-meas></f16-meas>`; }
    });
    defineComponent('f16-swp', class extends Component {
        template() { return html`<div class="f16-wrap" style="width:${M.w}px"><f16-sw></f16-sw></div>`; }
    });
    describe('f16 S-MOUNT 11: whole-template switch', function (it) {
        it('a component the new template creates measures the wrapper the same write resized', async () => {
            M.mode = 'a'; M.w = 50; const p = mount('f16-swp'); await settle(); measured = null;
            M.w = 300; M.mode = 'b'; await p.nextRender(); await settle();
            p.remove(); await settle();
            assert.equal(measured, 300);
        });
    });
}

// Second pass finding 1: the commit that follows a component's creation also re-writes one of its
// props (a sibling reports from its propsChanged; the page hands the report on). mounted() runs
// before that propsChanged and reads the delivered value; the change is replayed after it (variant A).
{
    const log = [];
    defineComponent('f16-msrc', class extends Component {
        static props = { n: 0 };
        propsChanged(name) { if (name === 'n') this.dispatchEvent(new CustomEvent('loaded', { bubbles: true, detail: 'doc' + this.props.n })); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('f16-med', class extends Component {
        static props = { value: '' };
        mounted() { this.ed = { text: this.props.value }; log.push('mounted ' + this.props.value); }
        propsChanged(name, v) { if (name === 'value') { log.push((this.ed ? '' : 'BEFORE mounted: ') + 'propsChanged ' + v); this.ed.text = v; } }
        template() { return html`<b>${this.props.value}</b>`; }
    });
    defineComponent('f16-medp', class extends Component {
        constructor(p) { super(p); this.state = { open: false, src: 0, text: 'a' }; }
        onLoaded(e) { if (this.viaSync) flushSync(() => { this.state.text = e.detail; }); else this.state.text = e.detail; }
        template() { return html`<f16-msrc n="${this.state.src}" on-loaded="onLoaded"></f16-msrc>${when(this.state.open, () => html`<f16-med value="${this.state.text}"></f16-med>`)}`; }
    });
    describe('f16 second pass 1: mounted() before a prop the same cascade delivers', function (it) {
        for (const how of ['a plain write', 'await nextRender()', 'flushSync() in the reporting handler']) it(`one handler opens the component and changes a sibling that reports in the commit (${how})`, async () => {
            const p = mount('f16-medp'); await settle(); log.length = 0; p.viaSync = how.startsWith('flushSync');
            const c = capture();
            p.state.open = true; p.state.src++;
            if (how === 'await nextRender()') await p.nextRender(); else await settle();
            await settle();
            const lines = c.stop(), text = p.querySelector('f16-med').ed && p.querySelector('f16-med').ed.text;
            p.remove(); await settle();
            assert.deepEqual({ log: log.slice(), text, errors: lines.length }, { log: ['mounted doc1', 'propsChanged doc1'], text: 'doc1', errors: 0 });
        });
    });
}

// Created in a LATER pass of the commit, its prop changed in a pass after that: mounted() first,
// reading the latest value, then each change replayed (variant A).
{
    const log = [];
    defineComponent('f16-zsrc', class extends Component {
        static props = { n: 0, ev: '' };
        propsChanged(name) { if (name === 'n' && this.props.n) this.dispatchEvent(new CustomEvent(this.props.ev, { bubbles: true, detail: 'doc' + this.props.n })); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('f16-zed', class extends Component {
        static props = { value: '' };
        mounted() { this.ed = 1; log.push('mounted ' + this.props.value); }
        propsChanged(name, v, old) { if (name === 'value') log.push((this.ed ? '' : 'BEFORE mounted: ') + `propsChanged ${old}->${v}`); }
        template() { return html`<b>${this.props.value}</b>`; }
    });
    defineComponent('f16-zpg', class extends Component {
        constructor(p) { super(p); this.state = { open: false, src: 0, src2: 0, text: 'a' }; }
        onOne() { this.state.open = true; this.state.src2++; }
        onTwo(e) { this.state.text = e.detail; }
        template() { return html`<f16-zsrc ev="one" n="${this.state.src}" on-one="onOne"></f16-zsrc><f16-zsrc ev="two" n="${this.state.src2}" on-two="onTwo"></f16-zsrc>${when(this.state.open, () => html`<f16-zed value="${this.state.text}"></f16-zed>`)}`; }
    });
    describe('f16 second pass 1, q5z: created in a later pass of the commit', function (it) {
        for (const how of ['a plain write', 'flushSync()']) it(`mounted() before propsChanged() (${how})`, async () => {
            const p = mount('f16-zpg'); await settle(); log.length = 0;
            const c = capture();
            if (how === 'flushSync()') flushSync(() => { p.state.src++; }); else p.state.src++;
            await settle();
            const first = log.slice();
            p.state.text = 'doc2'; await p.nextRender(); await settle();
            const lines = c.stop();
            p.remove(); await settle();
            assert.deepEqual({ first, log: log.slice(), errors: lines.length },
                { first: ['mounted doc1', 'propsChanged a->doc1'], log: ['mounted doc1', 'propsChanged a->doc1', 'propsChanged doc1->doc2'], errors: 0 });
        });
    });
}

// S-D1 3, 5, 8: x-model's rewrite as a mark the commit delivers.
{
    let seen = [];
    defineComponent('f16-dfl', class extends Component {
        static props = { value: 0 };
        propsChanged(name, v) { if (name === 'value') seen.push({ v, flag: this._flag === true }); }
        send(v) { this._flag = false; this.emitChange(null, v); this._flag = true; }
        template() { return html`<span class="v">${this.props.value}</span>`; }
    });
    defineComponent('f16-dpg', class extends Component {
        constructor(p) { super(p); this.state = { v: 5, list: [1] }; }
        template() { return html`<f16-dfl class="a" x-model="v"></f16-dfl><f16-dfl class="b" x-model="list"></f16-dfl>`; }
    });
    describe('f16 S-D1: x-model delivers through the commit', function (it) {
        it('a field that sets a flag after emitChange() sees it set in its own-value propsChanged', async () => {
            const p = mount('f16-dpg'); await settle(); seen = [];
            p.querySelector('.a').send(6); await p.nextRender(); await settle();
            const got = seen.slice();
            p.remove(); await settle();
            assert.deepEqual(got, [{ v: 6, flag: true }]);
        });
        it('an x-model\'d array field gets one propsChanged per emit', async () => {
            const p = mount('f16-dpg'); await settle(); seen = [];
            const b = p.querySelector('.b');
            b.send([1, 2]); await p.nextRender(); await settle();
            b.send([1, 2, 3]); await p.nextRender(); await settle();
            const got = seen.map(s => s.v.length);
            p.remove(); await settle();
            assert.deepEqual(got, [2, 3]);
        });
        it('a field that sends the value the state already holds: a later page write is one ordinary change', async () => {
            const p = mount('f16-dpg'); await settle(); seen = [];
            const a = p.querySelector('.a');
            a.send(5); await p.nextRender(); await settle();      // no state change, nothing queued
            a.value = 7; await settle();                         // the field's prop moves by a direct set
            p.state.v = 9; await p.nextRender(); await settle(); // later, unrelated: the page writes 9
            const got = seen.map(s => s.v);
            p.remove(); await settle();
            assert.deepEqual(got, [7, 9]);
        });
    });
}

// S-D1 8 x the stop: a mark whose write the stop dropped does not replay at a later page write.
// The field and its writer stay healthy: the stop is an unrelated, uncharged effect loop in the
// same task, so the field's own propsChanged is the observation (F12; break: the stop keeps
// sentUp - the field sees the sent value replayed before 1000).
{
    let seen = [];
    defineComponent('f16-sm', class extends Component {
        static props = { value: 0 };
        propsChanged(name, v) { if (name === 'value') seen.push(v); }
        template() { return html`<span class="v">${this.props.value}</span>`; }
    });
    defineComponent('f16-smp', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        template() { return html`<f16-sm x-model="n"></f16-sm>`; }
    });
    describe('f16 S-D1 8: a mark and the stop', function (it) {
        it('after a stop, a page write replays nothing: no stale mark reaches the field', async () => {
            const p = mount('f16-smp'); await settle();
            const f = p.querySelector('f16-sm'), c = capture();
            seen = [];
            f.emitChange(null, 5);                 // the mark is set, the page's write queued
            stopNow();                             // same task: a stop
            await task();
            p.state.n = 1000; await p.nextRender(); await settle(); c.stop();
            const got = { seen: seen.slice(), stops: c.lines.filter(l => l.startsWith('[VDX] loop stopped')).length, dom: f.querySelector('.v').textContent };
            p.remove(); await settle();
            assert.deepEqual(got, { seen: [1000], stops: 1, dom: '1000' }, JSON.stringify(got) + JSON.stringify(c.lines));
        });
    });
}

// Second pass finding 2: the page rewrites what the field sent and calls flushSync(); the field's
// propsChanged for the sent value reports a clamp, which that flushSync() commits. The page's
// held rewrite is older than the clamp and must not land on top of it.
{
    let seen = [];
    defineComponent('f16-clamp', class extends Component {
        static props = { value: 0 };
        send(v) { this.emitChange(null, v); }
        propsChanged(name, v) { if (name !== 'value') return; seen.push(v); if (v > 5) this.emitChange(null, 5); }
        template() { return html`<b class="v">${this.props.value}</b>`; }
    });
    defineComponent('f16-clampp', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        onN(e, v) { if (v === 7) this.state.n = 6; flushSync(() => {}); }
        template() { return html`<f16-clamp x-model="n" on-change="onN"></f16-clamp>`; }
    });
    describe('f16 second pass 2: a held x-model write and a newer commit', function (it) {
        it('the clamp committed by a nested flushSync() wins over the page\'s held rewrite', async () => {
            const p = mount('f16-clampp'); await settle(); seen = [];
            const f = p.querySelector('f16-clamp');
            f.send(7); await settle();
            const got = { state: p.state.n, prop: f.props.value, dom: f.querySelector('.v').textContent };
            p.remove(); await settle();
            assert.deepEqual(got, { state: 5, prop: 5, dom: '5' }, JSON.stringify(seen));
        });
    });
}
