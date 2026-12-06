/**
 * Each loop shape ends in exactly one stop, and where the stop's error goes. The timing lines
 * print with ALL=1.
 */
import { describe, assert } from './test-runner.js';
import { createEffect, reactive, flushEffects } from '../../lib/core/reactivity.js';
import { defineComponent, html, Component, flushSync, nextRender, onLoopStop } from '../../lib/framework.js';
import { primeStop, stopNow } from './loop-helpers.js';

const watch = () => {
    const lines = [], warns = [], oe = console.error, ow = console.warn;
    let first = 0, stopAt = 0; const t0 = performance.now();
    console.error = (...a) => { const s = String(a[0]); lines.push(s); if (!stopAt && s.includes('loop stopped')) stopAt = performance.now() - t0; };
    console.warn = (...a) => { warns.push(String(a[0])); if (!first) first = performance.now() - t0; };
    const h = (e) => { e.preventDefault(); };
    window.addEventListener('error', h);
    return { lines, warns, at: () => ({ firstDefer: Math.round(first), stop: Math.round(stopAt) }),
        off: () => { console.error = oe; console.warn = ow; window.removeEventListener('error', h); } };
};
const stops = (w) => w.lines.filter(l => l.includes('loop stopped')).length;
const until = async (pred, ms) => { const t0 = performance.now(); while (!pred() && performance.now() - t0 < ms) await new Promise(r => setTimeout(r, 25)); };
const report = (name, w, extra = {}) => '[loop-stop-ends] ' + name + ' ' + JSON.stringify({ stops: stops(w), defers: w.warns.length, ...w.at(), ...extra });

describe('loop stop: each loop shape ends once', function (it) {
    it('prop echo, parent <-> child', async () => {
        defineComponent('lse-child', class extends Component {
            static props = { v: 0, onv: null };
            propsChanged(p, v) { if (p === 'v' && this.props.onv) this.props.onv(v + 1); }
            template() { return html`<i>${this.props.v}</i>`; }
        });
        defineComponent('lse-parent', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            bump = (v) => { this.state.n = v; };
            template() { return html`<lse-child v="${this.state.n}" onv="${this.bump}"></lse-child>`; }
        });
        const w = watch(); onLoopStop(() => {});
        const el = document.createElement('lse-parent'); document.body.append(el);
        await new Promise(r => setTimeout(r, 50));
        el.state.n = 1;
        await until(() => stops(w) > 0, 20000); await new Promise(r => setTimeout(r, 300));
        const msg = report('prop-echo', w); w.off(); onLoopStop(null); el.remove();
        assert.ok(stops(w) === 1, msg); console.log(msg);
    });
    it('an effect that calls flushSync() writing what it reads', async () => {
        const s = reactive({ n: 0 });
        const w = watch(); onLoopStop(() => {});
        const e = createEffect(() => { const n = s.n; if (n) flushSync(() => { s.n = n + 1; }); });
        s.n = 1;
        await until(() => stops(w) > 0, 20000); await new Promise(r => setTimeout(r, 300));
        const msg = report('nested-flushSync', w); w.off(); onLoopStop(null); e.dispose();
        assert.ok(stops(w) === 1, msg); console.log(msg);
    });
    it('an app loop of write + await nextRender() over a non-settling echo (runs until the app quits)', async () => {
        const s = reactive({ n: 0 }); let go = true, rounds = 0;
        const w = watch(); onLoopStop(() => {});
        const e = createEffect(() => { const n = s.n; if (n) s.n = n + 1; });
        (async () => { while (go && rounds < 5) { rounds++; s.n = 1; await nextRender(); } })();
        await until(() => rounds >= 5 && stops(w) >= 5, 30000);
        go = false; await new Promise(r => setTimeout(r, 300));
        const msg = report('await-nextRender', w, { rounds }); w.off(); onLoopStop(null); e.dispose();
        assert.ok(stops(w) >= 1, msg); console.log(msg);
    });
    it('a render loop under flushSync(): one stop, nothing thrown to the caller', async () => {
        defineComponent('lse-render', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { const n = this.state.n; if (n > 0) this.state.n = n + 1; return html`<i>${n}</i>`; }
        });
        const el = document.createElement('lse-render'); document.body.append(el);
        await new Promise(r => setTimeout(r, 50));
        const w = watch(); onLoopStop(() => {});
        let threw = null;
        try { flushSync(() => { el.state.n = 1; }); } catch (e) { threw = String(e.message).slice(0, 40); }
        await until(() => stops(w) > 0, 20000); await new Promise(r => setTimeout(r, 300));
        const msg = report('flushSync-caller', w, { threw }); w.off(); onLoopStop(null); el.remove();
        assert.ok(stops(w) === 1 && threw === null, msg); console.log(msg);
    });
});

// A stop is never thrown to a flushSync() caller: it goes on a timer, where window.onerror sees it
describe('loop stop: where the error goes', function (it) {
    const errors = () => {
        const seen = [], oe = console.error;
        console.error = () => {};
        const h = (e) => { if (String(e.message).includes('loop stopped')) { seen.push(e.message); e.preventDefault(); } };
        window.addEventListener('error', h);
        return { seen, off: () => { console.error = oe; window.removeEventListener('error', h); } };
    };
    it('stopNow() makes exactly one stop, in its task', async () => {
        await new Promise(r => setTimeout(r, 0));
        const w = errors(); onLoopStop(() => {});
        stopNow();
        await new Promise(r => setTimeout(r, 50));
        w.off(); onLoopStop(null);
        assert.equal(w.seen.length, 1);
    });
    it('a stop whose 50,000th pass falls inside flushSync(): the caller gets no Error; window.onerror sees it once', async () => {
        const s = reactive({ n: 0 });
        const e = createEffect(() => { s.n; });
        await new Promise(r => setTimeout(r, 0));
        const w = errors(); onLoopStop(() => {});
        let threw = null, after = false;
        primeStop();
        try { flushSync(() => { s.n++; }); after = true; } catch (err) { threw = err; }
        const sync = w.seen.length;
        await new Promise(r => setTimeout(r, 50));
        w.off(); onLoopStop(null); e.dispose();
        assert.equal(threw, null, 'thrown to the caller: ' + (threw && threw.message));
        assert.ok(after, 'flushSync() returned');
        assert.equal(sync, 0, 'not reported synchronously');
        assert.equal(w.seen.length, 1);
    });
});
