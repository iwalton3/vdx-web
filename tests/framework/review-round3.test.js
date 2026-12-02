/**
 * Review round 3 of 1.3.0 (triage 2026-12-02-v1x-review-r3, plan.md). Rows ported
 * from that round's probes; each was red at 2e35aa6 unless it says it pins.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, each, Component, flushRenders } from '../../lib/framework.js';
import { linked } from '../../lib/utils.js';

const tick = () => new Promise(r => setTimeout(r, 20));
let n = 0;
const T = (p) => 'rr3-' + p + '-' + (++n);
function mount(tag) {
    const el = document.createElement(tag);
    document.body.appendChild(el);
    return el;
}

describe('Review round 3: getters inside the change hooks (A1)', function(it) {
    it('a getter cached before the write reads the new value inside propsChanged', async () => {
        const tag = T('pc'); const seen = []; let tpl = 0;
        defineComponent(tag, class extends Component {
            static props = { x: 1 };
            get dbl() { return this.props.x * 2; }
            propsChanged(p, v) { seen.push(this.dbl); }
            template() { tpl++; return html`<i>${this.dbl}</i>`; }
        });
        const el = mount(tag); await tick();
        const before = tpl;
        el.x = 5;
        await tick();
        const dom = el.querySelector('i').textContent;
        el.remove();
        assert.deepEqual(seen, [10]);
        assert.equal(dom, '10');
        assert.equal(tpl - before, 1, 'still one render for one write');
    });
    it('a setProps batch: a getter over both props reads the batch in each propsChanged', async () => {
        const tag = T('pcb'); const seen = [];
        defineComponent(tag, class extends Component {
            static props = { a: 1, b: 1 };
            get sum() { return this.props.a + this.props.b; }
            propsChanged(p) { seen.push([p, this.sum]); }
            template() { return html`<i>${this.sum}</i>`; }
        });
        const el = mount(tag); await tick();
        el.setProps({ a: 2, b: 3 });
        el.remove();
        assert.deepEqual(seen, [['a', 5], ['b', 5]]);
    });
});

const dom = (el) => el.innerHTML.replace(/<!--.*?-->/g, '');
function quiet() {
    const c = { err: 0, winErr: 0 };
    const oe = console.error;
    console.error = () => { c.err++; };
    const h = (e) => { c.winErr++; e.preventDefault(); };
    window.addEventListener('error', h);
    c.stop = () => { console.error = oe; window.removeEventListener('error', h); };
    return c;
}

describe('Review round 3: json-* hydration commits (A3)', function(it) {
    let sid = 0;
    const script = (json) => { const s = document.createElement('script'); s.type = 'application/json'; s.id = 'rr3-json-' + (++sid); s.textContent = json; document.body.appendChild(s); return s; };
    function def(log) {
        const tag = T('json');
        defineComponent(tag, class extends Component {
            static props = { x: 0, label: 'd' };
            state = { x: linked(() => this.props.x), label: linked(() => this.props.label) };
            propsChanged(p, v, o) { log.push(['pc', p, v, o]); }
            template() { return html`<i>${this.state.x}|${this.state.label}</i>`; }
        });
        return tag;
    }
    for (const branch of ['inline', 'script']) {
        it(`${branch}: first connect calls no hook and writes no attribute (as 1.2)`, async () => {
            const log = []; const tag = def(log); const scripts = [];
            const src = (json) => { if (branch === 'inline') return json; const s = script(json); scripts.push(s); return s.id; };
            const el = document.createElement(tag);
            el.setAttribute('json-x', src('2')); el.setAttribute('json-label', src('"hi"'));
            document.body.appendChild(el); await tick();
            const s = [log.length, el.props.x, el.props.label, [...el.attributes].map(a => a.name)];
            el.remove(); scripts.forEach(x => x.remove());
            assert.deepEqual(s, [0, 2, 'hi', []]);
        });
        it(`${branch}: on reconnect the new value drops a stale written value`, async () => {
            const log = []; const tag = def(log); let s0 = null;
            const el = mount(tag); await tick();
            el.state.x = 9; log.length = 0;
            el.remove();
            if (branch === 'inline') el.setAttribute('json-x', '2'); else { s0 = script('2'); el.setAttribute('json-x', s0.id); }
            document.body.appendChild(el); await tick();
            const s = [el.state.x, el.querySelector('i').textContent, JSON.stringify(log)];
            el.remove(); if (s0) s0.remove();
            assert.deepEqual(s, [2, '2|d', '[]'], 'value, shown, no propsChanged (detached)');
        });
    }
});

// A host binding x="${state.x}" on childTag (the html tag cannot interpolate a tag name)
function bindingHost(childTag, start) {
    const host = T('bh');
    const mk = new Function(`return (html, self) => html\`<${childTag} x="\${self.state.x}"></${childTag}>\``)();
    defineComponent(host, class extends Component {
        constructor(p) { super(p); this.state = { x: start }; }
        template() { return mk(html, this); }
    });
    return mount(host);
}

describe('Review round 3: one template write of a nullish value, one call (A5, owner Q-A5)', function(it) {
    async function row({ dflt = 'seed', start = 'old', to }) {
        const child = T('c5'); const log = [];
        class Child extends Component {
            static props = { x: dflt };
            propsChanged(p, v, o) { log.push(['pc', String(v), String(o)]); }
            template() { return html`<i>${String(this.props.x)}</i>`; }
        }
        defineComponent(child, Child);
        const h = bindingHost(child, start);
        await tick();
        const c = h.firstElementChild;
        log.length = 0;
        h.state.x = to; flushRenders(); await tick();
        const out = { log, prop: String(c.props.x), attr: c.getAttribute('x') };
        h.remove();
        return out;
    }
    it('undefined resolves to the default: one propsChanged (1.2 had an intermediate null)', async () => {
        const r = await row({ to: undefined });
        assert.deepEqual(r.log, [['pc', 'seed', 'old']]);
    });
    it('false: one propsChanged', async () => {
        const r = await row({ to: false });
        assert.deepEqual(r.log, [['pc', 'false', 'old']]);
    });
    it('undefined with a non-string default: one propsChanged to the default', async () => {
        const r = await row({ dflt: 0, to: undefined });
        assert.deepEqual(r.log, [['pc', '0', 'old']]);
    });
    it('pins: undefined resolving to the stored value calls nothing and leaves no attribute (a child never handed x)', async () => {
        const r = await row({ start: 'seed', to: undefined });
        assert.deepEqual([r.log, r.prop, r.attr], [[], 'seed', null]);
    });
    it('pins: a third-party owner still gets the removal and the property write', async () => {
        const tp = 'rr3-tp-' + (++n); const log = [];
        customElements.define(tp, class extends HTMLElement {
            static get observedAttributes() { return ['x']; }
            attributeChangedCallback(a, o, v) { log.push(['acb', String(v)]); }
            get x() { return this._x; }
            set x(v) { log.push(['set', String(v)]); this._x = v; }
        });
        const h = bindingHost(tp, 'old'); await tick();
        const c = h.firstElementChild;
        c.setAttribute('x', 'stale'); log.length = 0;
        h.state.x = undefined; flushRenders(); await tick();
        const out = [log, c.getAttribute('x')];
        h.remove();
        assert.deepEqual(out, [[['acb', 'null'], ['set', 'undefined']], null]);
    });
});

describe('Review round 3: smaller core items (A6)', function(it) {
    it('C10 pin: 0 -> -0 is no change, as on 1.2 (===, not Object.is)', async () => {
        const tag = T('negz'); const log = [];
        defineComponent(tag, class extends Component {
            static props = { value: 1 };
            propsChanged(p, v) { log.push(Object.is(v, -0) ? '-0' : String(v)); }
            template() { return html`<i></i>`; }
        });
        const el = mount(tag); await tick();
        el.value = 0; el.value = -0;
        el.remove();
        assert.deepEqual(log, ['0']);
    });
});

// Every row's expectation is v1.2.0's (measure/select-matrix.md, owner Q-SEL "Match 1.2"
// and Q-B1-EMPTY); SEL's re-apply of a non-empty value is the one addition.
describe("Review round 3: a bound <select> writes '' and nullish as 1.2 (B1, B2)", function(it) {
    const shown = (s) => s.selectedIndex < 0 ? '(blank)' : s.options[s.selectedIndex].textContent;
    const OPTS = {
        noEmpty: () => html`<option value="a">A</option><option value="b">B</option>`,
        emptyLast: () => html`<option value="a">A</option><option value="">None</option>`,
        markupSel: () => html`<option value="a">A</option><option value="b" selected>B</option>`,
    };
    async function sel(state, bind, opts) {
        const tag = T('sel');
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.state = state; }
            template() {
                const o = typeof opts === 'function' ? opts() : each(this.state.opts, x => html`<option value="${x}">${x}</option>`);
                return bind === 'xmodel' ? html`<select x-model="v">${o}</select>` : html`<select value="${this.state.v}">${o}</select>`;
            }
        });
        const el = mount(tag); await tick();
        return el;
    }
    for (const bind of ['value', 'xmodel']) {
        it(`${bind}: '' / null / false / undefined at mount leave the browser default`, async () => {
            const got = [];
            for (const v of ['', null, false, undefined]) for (const [k, o] of Object.entries(OPTS)) {
                const el = await sel({ v }, bind, o);
                got.push(`${String(v)}|${k}=${shown(el.querySelector('select'))}`); el.remove();
            }
            const want = [];
            for (const v of ['', null, false, undefined]) for (const k of Object.keys(OPTS)) want.push(`${String(v)}|${k}=${k === 'markupSel' ? 'B' : 'A'}`);
            assert.deepEqual(got, want);
        });
        it(`${bind}: after a value, '' / null / false / undefined select the value="" option, else blank`, async () => {
            const got = [];
            for (const v of ['', null, false, undefined]) for (const [k, o] of Object.entries(OPTS)) {
                const el = await sel({ v: 'a' }, bind, o);
                el.state.v = v; await tick();
                got.push(`${String(v)}|${k}=${shown(el.querySelector('select'))}`); el.remove();
            }
            const want = [];
            for (const v of ['', null, false, undefined]) for (const k of Object.keys(OPTS)) want.push(`${String(v)}|${k}=${k === 'emptyLast' ? 'None' : '(blank)'}`);
            assert.deepEqual(got, want);
        });
    }
    it("options that arrive late: '' and null show the first option (1.2); a value is re-applied (SEL)", async () => {
        const got = [];
        for (const v of ['', null, 'b']) {
            const el = await sel({ v, opts: [] }, 'value');
            el.state.opts = ['a', 'b']; await tick(); await tick();
            got.push(shown(el.querySelector('select'))); el.remove();
        }
        assert.deepEqual(got, ['a', 'a', 'b']);
    });
    it('a value="" option that is not first: state "" shows it, and a user pick of it stays', async () => {
        const el = await sel({ v: 'a' }, 'xmodel', OPTS.emptyLast);
        const s = el.querySelector('select');
        el.state.v = ''; await tick();
        const prog = shown(s);
        el.state.v = 'a'; await tick();
        s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); await tick();
        const picked = [shown(s), el.state.v]; el.remove();
        assert.equal(prog, 'None');
        assert.deepEqual(picked, ['None', '']);
    });
    it('B2: the selected option\'s value patched in place re-applies the bound value', async () => {
        const el = await sel({ v: 'a', opts: ['a', 'b'] }, 'xmodel');
        el.state.opts = ['x', 'a']; await tick(); await tick();
        const got = [shown(el.querySelector('select')), el.state.v]; el.remove();
        assert.deepEqual(got, ['a', 'a']);
    });
});

// Owner Q-C8: leaving a refused write's error state runs the move path on the same
// element (unmounted(), then mounted() again), so DOM-owning components re-bind.
