/**
 * The loop stop (owner ruling 2026-12-06, overnight RESIDUALS R1): loud, ideally at the error
 * boundary; no legitimate work trips it; a loop is stopped within about a second; the cost is
 * small beside the render; no repair - it stops and throws. reactivity.js countRun.
 * Red on 7dc6519: the microtask loop ran unbounded, the 75-link chain was cut at 50 passes, the
 * 1100-link chain at 1000 links, and a looping render was disposed without its renderError().
 */

import { describe, assert } from './test-runner.js';
import { createEffect, reactive, withoutTracking } from '../../lib/core/reactivity.js';
import { defineComponent, html, Component, flushSync } from '../../lib/framework.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const busy = (ms) => { const end = performance.now() + ms; while (performance.now() < end); };
// what a stop reports: a console.error line and an Error on a timer (or to the flushSync caller)
const watch = () => {
    const lines = [], errs = [], oe = console.error;
    console.error = (...a) => { lines.push(String(a[0])); };
    const h = (e) => { errs.push(String(e.error ? e.error.message : e.message)); e.preventDefault(); };
    window.addEventListener('error', h);
    return { lines, errs, off: () => { console.error = oe; window.removeEventListener('error', h); } };
};
const stops = (w) => w.lines.filter(l => l.includes('loop stopped')).length;

describe('loop stop', function (it) {
    it('a loop through deliveries that hops microtasks is stopped in about a second, loudly (Astra r3 loop)', async () => {
        // each round connects a new component and writes its prop; its propsChanged re-triggers
        // the effect. 2ms a round: 7dc6519 ran it to the guard (6s)
        const GUARD = 3000, s = reactive({ n: 0 }), host = document.createElement('div');
        document.body.appendChild(host);
        let calls = 0;
        defineComponent('ls-loop', class extends Component {
            static props = { v: 0 };
            propsChanged() { busy(2); if (++calls < GUARD) s.n++; }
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
        assert.ok(ms < 2000, `within about a second (${Math.round(ms)}ms)`);
        assert.equal(stops(w), 1, 'one console.error line');
        assert.ok(w.errs.some(e => e.includes('loop stopped')), 'and an Error on a timer: ' + w.errs.join(' | '));
    });

    it('a render that loops shows its renderError() with the stop', async () => {
        defineComponent('ls-self', class extends Component {
            constructor(p) { super(p); this.state = { go: false, n: 0 }; }
            template() { if (this.state.go) this.state.n = this.state.n + 1; return html`<b>${this.state.n}</b>`; }
            renderError(e) { return html`<i class="fallback">${e.message}</i>`; }
        });
        const el = document.createElement('ls-self'); document.body.appendChild(el);
        await settle();
        const w = watch();
        el.state.go = true;
        const t0 = performance.now();
        while (performance.now() - t0 < 5000 && !el.querySelector('.fallback')) await new Promise(r => setTimeout(r, 50));
        const ms = performance.now() - t0;
        await settle(); w.off();
        const fb = el.querySelector('.fallback'), text = fb ? fb.textContent : 'no fallback';
        el.remove();
        assert.ok(text.includes('loop stopped'), 'the fallback shows the stop: ' + text);
        assert.ok(ms < 2000, `within about a second (${Math.round(ms)}ms)`);
        assert.ok(stops(w) >= 1, 'logged');
    });

    it('with no renderError() of its own, the nearest ancestor that has one shows the stop', async () => {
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
        while (performance.now() - t0 < 5000 && !el.querySelector('.fallback')) await new Promise(r => setTimeout(r, 50));
        await settle(); w.off();
        const fb = el.querySelector('.fallback'), text = fb ? fb.textContent : 'no fallback', child = !!el.querySelector('ls-anc-child');
        el.remove();
        assert.ok(text.includes('loop stopped'), 'the ancestor shows the stop: ' + text);
        assert.ok(!child, 'its fallback replaced the subtree');
        assert.ok(w.lines.some(l => l.includes('<ls-anc-child>') && l.includes('shown by <ls-anc>')), 'the line names both: ' + w.lines.join(' | '));
    });

    it('a stopped boundary stays fired until a prop write from outside re-instantiates it', async () => {
        defineComponent('ls-reset-in', class extends Component {
            static props = { bad: true };
            constructor(p) { super(p); this.state = { go: false, k: 0 }; }
            template() { if (this.props.bad && this.state.go) this.state.k = this.state.k + 1; return html`<b>${this.state.k}</b>`; }
            renderError(e) { return html`<i class="fallback">stopped</i>`; }
        });
        defineComponent('ls-reset', class extends Component {
            constructor(p) { super(p); this.state = { bad: true }; }
            template() { return html`<ls-reset-in bad="${this.state.bad}"></ls-reset-in>`; }
        });
        const el = document.createElement('ls-reset'); document.body.appendChild(el);
        await settle();
        const inner = el.querySelector('ls-reset-in'), w = watch();
        inner.state.go = true;
        const t0 = performance.now();
        while (performance.now() - t0 < 5000 && !inner.querySelector('.fallback')) await new Promise(r => setTimeout(r, 50));
        await settle();
        const fired = inner.innerHTML.includes('stopped');
        inner.state.go = false; inner.state.k = 0; await settle();         // its own state: still fired
        const afterOwn = inner.innerHTML.includes('stopped');
        el.state.bad = false; await settle();                              // a prop from outside resets it
        const afterProp = inner.querySelector('b') ? inner.querySelector('b').textContent : inner.innerHTML;
        inner.state.k = 5; await settle();                                 // and it is live again
        const live = inner.querySelector('b') ? inner.querySelector('b').textContent : inner.innerHTML;
        w.off(); el.remove();
        assert.equal(`${fired} ${afterOwn} ${afterProp} ${live}`, 'true true 0 5');
    });

    it('an echo between a parent and its child always reaches a boundary, whichever count trips first', async () => {
        // the commit's own count can trip first: the stop is charged to the component that ran most
        let on = false, calls = 0;
        defineComponent('ls-echo-c', class extends Component {
            static props = { n: 0 };
            propsChanged() { if (on && ++calls < 2e6) this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }
            template() { return html`<s>${this.props.n}</s>`; }
        });
        defineComponent('ls-echo', class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            bump() { this.state.n = this.state.n === 1 ? 2 : 1; }
            template() { return html`<ls-echo-c n="${this.state.n}" on-bump="bump"></ls-echo-c>`; }
            renderError(e) { return html`<i class="fallback">${e.message}</i>`; }
        });
        const results = [];
        for (let round = 0; round < 3; round++) {
            const el = document.createElement('ls-echo'); document.body.appendChild(el);
            await settle();
            const w = watch(); on = true; calls = 0;
            el.state.n = 1;
            const t0 = performance.now();
            while (performance.now() - t0 < 5000 && !el.querySelector('.fallback')) await new Promise(r => setTimeout(r, 50));
            on = false; await settle(); w.off();
            const fb = el.querySelector('.fallback');
            results.push(fb ? 'fallback' : 'none');
            el.remove();
        }
        assert.deepEqual(results, ['fallback', 'fallback', 'fallback']);
    });

    it('flushSync() throws the stop to its caller: an endless chain of mounted() hooks', async () => {
        const GUARD = 5000, host = document.createElement('div');
        document.body.appendChild(host);
        let mounts = 0, threw = null;
        defineComponent('ls-chain', class extends Component {
            mounted() { busy(0.5); if (++mounts < GUARD) host.appendChild(document.createElement('ls-chain')); }
        });
        const w = watch();
        try { flushSync(() => { host.appendChild(document.createElement('ls-chain')); }); } catch (e) { threw = e; }
        await settle(); w.off(); host.remove();
        assert.ok(mounts < GUARD, `stopped by the framework (${mounts} mounts)`);
        assert.ok(threw && threw.message.includes('loop stopped'), 'the caller got the Error: ' + (threw && threw.message));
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

    it('finite work is not stopped: a 1100-link chain under flushSync completes', async () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        let mounts = 0;
        defineComponent('ls-long', class extends Component {
            mounted() { if (++mounts < 1100) host.appendChild(document.createElement('ls-long')); }
        });
        const w = watch();
        flushSync(() => { host.appendChild(document.createElement('ls-long')); });
        const atReturn = mounts;
        await settle(); w.off(); host.remove();
        assert.equal(atReturn, 1100);
        assert.equal(stops(w), 0);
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
