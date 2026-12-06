/**
 * 1.3 microtask commit: rows for plan 2026-12-04-microtask-commit-1-3, each added with its item.
 * Record: /home/izzie/repos/vdx-web.git/plan/2026-12-04-microtask-commit-1-3/ (plan.md, evidence/).
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, each } from '../../lib/framework.js';
import { linked } from '../../lib/utils.js';
// static imports only: a top-level await here makes index.html's module graph async, and its
// load listener is then added after load has fired - the suite never starts
import '../../ui/form/input-number.js';
import '../../ui/form/checkbox.js';

const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const task = () => new Promise(r => setTimeout(r, 0));
const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };

// F1: a prop commit is a microtask after the write, not a frame
{
    defineComponent('r13-f1-c', class extends Component {
        static props = { v: '' };
        template() { return html`<b>${this.props.v}</b>`; }
    });
    defineComponent('r13-f1-p', class extends Component {
        constructor(p) { super(p); this.state = { v: 'a' }; }
        template() { return html`<r13-f1-c v="${this.state.v}"></r13-f1-c>`; }
    });
    describe('1.3 F1: the prop commit runs before the next task', function (it) {
        it('a parent write is in the child\'s prop and DOM in a setTimeout(0)', async () => {
            const p = mount('r13-f1-p'); await settle();
            p.state.v = 'b'; await task();
            const c = p.querySelector('r13-f1-c'); const got = `${c.v}/${c.querySelector('b').textContent}`; p.remove();
            assert.equal(got, 'b/b');
        });
    });
}

// F2's chain-beside-a-loop rows (no link torn by the stop) were removed in overnight round 4: the
// loop stop makes no consistency promise (owner ruling 2026-12-06; loop-stop.test.js).

// F2: a loop that goes quiet between rounds - here the child re-emits after a microtask - is
// stopped like any other: no macrotask between rounds, so one window counts it
{
    const STOP = 2e6;
    let hop = false, calls = 0;
    defineComponent('r13-hop-c', class extends Component {
        static props = { n: 0 };
        propsChanged() { calls++; if (calls > STOP) hop = false; if (hop) queueMicrotask(() => { if (hop) this.dispatchEvent(new CustomEvent('bump', { bubbles: true })); }); }
        template() { return html`<s>${this.props.n}</s>`; }
    });
    defineComponent('r13-hop-p', class extends Component {
        constructor(p) { super(p); this.state = { n: 0 }; }
        bump() { this.state.n = this.state.n === 1 ? 2 : 1; }
        template() { return html`<r13-hop-c n="${this.state.n}" on-bump="bump"></r13-hop-c>`; }
    });
    describe('1.3 F2: a loop that hops a microtask is stopped', function (it) {
        // A stop can land while the app's own queued microtask is pending, and that re-triggers the
        // echo: a restart, which costs a fresh count. How many times it lands so is a race, so the
        // row asserts that it is stopped and then stays quiet, not a count
        it('an echo through queueMicrotask: stopped, then nothing more runs', async () => {
            const p = mount('r13-hop-p'); await settle();
            const oe = console.error; const lines = []; console.error = (...a) => { lines.push(String(a[0])); };
            const h = (e) => e.preventDefault(); window.addEventListener('error', h);
            const count = () => lines.filter(l => l.includes('loop stopped')).length;
            calls = 0; hop = true; const t0 = performance.now(); p.state.n = 1;
            let last = -1;
            while ((count() === 0 || calls !== last) && performance.now() - t0 < 3000) { last = calls; await settle(); }
            const ms = Math.round(performance.now() - t0), stopped = calls <= STOP && hop;
            const quiet = calls, stops = count();
            await settle(); const later = calls - quiet, after = count() - stops;
            hop = false; console.error = oe; await settle(); window.removeEventListener('error', h); p.remove();
            assert.ok(stopped && stops >= 1 && ms < 3000, `calls=${calls} ms=${ms} stops=${stops}`);
            assert.deepEqual({ later, after }, { later: 0, after: 0 });
        });
    });
}

// F5: a list scrolled inside a frame (a rAF-throttled scroll handler) gets its new rows and
// their offset in that same frame (f75a591: rows appeared, then jumped a frame later). The second
// callback of the frame reads both.
{
    const ROW = 20;
    defineComponent('r13-win', class extends Component {
        constructor(p) { super(p); this.state = { start: 0 }; }
        template() {
            const rows = Array.from({ length: 10 }, (_, i) => this.state.start + i);
            return html`<div class="off" style="transform: translateY(${this.state.start * ROW}px)">${each(rows, (i) => html`<p class="row" data-i="${i}">${i}</p>`, (i) => i)}</div>`;
        }
    });
    describe('1.3 F5: new rows and their offset commit in the same frame', function (it) {
        it('scrolled in a rAF callback: the next callback of that frame sees the new rows at the new offset', async () => {
            const el = mount('r13-win'); await settle();
            const got = await new Promise(resolve => {
                requestAnimationFrame(() => { el.state.start = 50; });
                requestAnimationFrame(() => {
                    const first = el.querySelector('.row');
                    resolve(`first=${first && first.dataset.i} transform=${el.querySelector('.off').style.transform}`);
                });
            });
            el.remove();
            assert.equal(got, 'first=50 transform=translateY(1000px)');
        });
    });
}

// D1 (owner Q-D1 "Spike it first", passed; Q-D1-SCOPE "D1 + reset() on both"): x-model sets
// the field's prop to what the field sent, so a page that rewrites the value in the same change
// handler - back to the value before the event - reaches a field holding a draft.
{
    defineComponent('r13-d1-fld', class extends Component {
        static props = { value: '' };
        constructor(p) { super(p); this.state = { draft: linked(() => this.props.value) }; }
        type(text) { this.state.draft = text; this.emitChange(null, text); }
        template() { return html`<b>${this.state.draft}</b>`; }
    });
    defineComponent('r13-d1-p', class extends Component {
        constructor(p) { super(p); this.state = { v: 'a' }; }
        strip(e, v) { if (e.target === e.currentTarget) this.state.v = String(v).replace(/\d/g, ''); }
        template() { return html`<r13-d1-fld x-model="v" on-change="strip"></r13-d1-fld>`; }
    });
    const seen = [];
    defineComponent('r13-d1-arr', class extends Component {
        static props = { value: [] };
        propsChanged(n, v) { seen.push(`${n}:${JSON.stringify(v)}`); }
        pick(x) { this.emitChange(null, [...(this.props.value || []), x]); }
        template() { return html`<i>${(this.props.value || []).join(',')}</i>`; }
    });
    defineComponent('r13-d1-arr-p', class extends Component {
        constructor(p) { super(p); this.state = { sel: ['a'] }; }
        template() { return html`<r13-d1-arr x-model="sel"></r13-d1-arr>`; }
    });
    describe('1.3 D1: a same-handler rewrite reaches an x-model field', function (it) {
        it('the field sends "a1", the page strips it back to "a": the draft shows "a"', async () => {
            const p = mount('r13-d1-p'); await settle();
            const f = p.querySelector('r13-d1-fld');
            f.type('a1'); await task();
            const got = `${f.state.draft}/${f.querySelector('b').textContent}/${p.state.v}`; p.remove();
            assert.equal(got, 'a/a/a');
        });
        it('an object value arrives once per emit (the state read-back, not the raw value)', async () => {
            const p = mount('r13-d1-arr-p'); await settle();
            const c = p.querySelector('r13-d1-arr'); seen.length = 0;
            c.pick('b'); await settle();
            const got = [...seen]; p.remove();
            assert.deepEqual(got, ['value:["a","b"]']);
        });
    });
}

// D1's recipe for value= + on-change (not reached by D1): the field's reset('value') after the
// page's write shows what the page holds. cl-checkbox and cl-input-number gain reset() in 1.3.
{
    defineComponent('r13-rs-p', class extends Component {
        constructor(p) { super(p); this.state = { num: 6, cb: true }; }
        num(e, v) { if (e.target !== e.currentTarget) return; this.state.num = v === 7 ? 6 : v; e.currentTarget.reset?.('value'); }
        cb(e, v) { if (e.target !== e.currentTarget) return; this.state.cb = v === false ? true : v; e.currentTarget.reset?.('value'); }
        template() { return html`<cl-input-number value="${this.state.num}" on-change="num"></cl-input-number><cl-checkbox value="${this.state.cb}" on-change="cb"></cl-checkbox>`; }
    });
    describe('1.3 D1 fallback recipe: reset() on cl-input-number and cl-checkbox', function (it) {
        it('number: the page rejects 7 by writing 6, then reset("value"): the box shows 6', async () => {
            const p = mount('r13-rs-p'); await settle();
            const f = p.querySelector('cl-input-number input');
            f.value = '7'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true }));
            await settle();
            const got = `${f.value}/${p.state.num}`; p.remove();
            assert.equal(got, '6/6');
        });
        it('checkbox: the page refuses the untick, then reset("value"): the box stays ticked', async () => {
            const p = mount('r13-rs-p'); await settle();
            const box = p.querySelector('cl-checkbox input');
            box.click(); await settle();
            const got = `${box.checked}/${p.state.cb}`; p.remove();
            assert.equal(got, 'true/true');
        });
    });
}
