/**
 * Review round 5 (1.3.0): rows for the fixes landed before planning.
 * Record: triage/2026-12-02-v1x-review-r5 (sort.md, "What landed").
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, createStore, each, flushSync } from '../../lib/framework.js';
import { linked, isWritten, resetLinked } from '../../lib/utils.js';
import { createEffect, flushEffects } from '../../lib/core/reactivity.js';
import '../../ui/form/textarea.js';
import { ClInputText } from '../../ui/form/input-text.js';
import { ClRating } from '../../ui/form/rating.js';
import '../../ui/data/virtual-list.js';
import '../../ui/form/calendar.js';
import '../../ui/form/input-mask.js';
import '../../ui/selection/autocomplete.js';
import '../../ui/misc/code-runner.js';
import '../../ui/panel/accordion.js';

let seq = 0;
const mount = (tag) => { const el = document.createElement(tag); document.body.appendChild(el); return el; };
const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// A page error at connect is reported, not thrown to the appendChild caller
function catchErrors(fn) {
    const errs = [];
    const onerr = (e) => { errs.push(e.message); e.preventDefault(); };
    window.addEventListener('error', onerr);
    try { fn(); } finally { window.removeEventListener('error', onerr); }
    return errs;
}

describe('review r5 C2: a getter read during construction reads undefined (FRAMEWORK.md, as 1.2)', function (it) {
    it('in the constructor, before state exists: undefined, and the component mounts', () => {
        const tag = `r5-c2-${++seq}`;
        let seen = 'unset';
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); seen = this.count; this.state = { items: [1, 2] }; }
            get count() { return this.state.items.length; }
            template() { return html`<b>${this.count}</b>`; }
        });
        let el;
        const errs = catchErrors(() => { el = mount(tag); });
        const text = el.querySelector('b') && el.querySelector('b').textContent;
        el.remove();
        assert.deepEqual(errs, []);
        assert.equal(seen, undefined);
        assert.equal(text, '2');
    });
    it('in a class field initialiser: undefined (`?? fallback` applies)', () => {
        const tag = `r5-c2-${++seq}`;
        defineComponent(tag, class extends Component {
            pageSize = this.visible ?? 10;
            constructor(p) { super(p); this.state = { rows: [1, 2, 3] }; }
            get visible() { return this.state.rows.length; }
            template() { return html`<b>${this.pageSize}</b>`; }
        });
        let el;
        const errs = catchErrors(() => { el = mount(tag); });
        const text = el.querySelector('b') && el.querySelector('b').textContent;
        el.remove();
        assert.deepEqual(errs, []);
        assert.equal(text, '10');
    });
    it('detached after a connect, the getter still runs (D6 kept)', () => {
        const tag = `r5-c2-${++seq}`;
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.state = { items: [1, 2] }; }
            get count() { return this.state.items.length; }
            template() { return html`<b>${this.count}</b>`; }
        });
        const el = mount(tag);
        el.remove();
        el.state.items.push(3);
        assert.equal(el.count, 3);
    });
});

describe('review r5 C3: wrapping state does not run a linked() field', function (it) {
    it('options data() with linked(() => this.props.items.length): no run before props exist', async () => {
        const tag = `r5-c3-${++seq}`;
        const calls = [];
        defineComponent(tag, {
            props: { items: [] },
            data() {
                return { n: linked(() => { calls.push(this.props.items === undefined ? 'no-props' : 'ok'); return this.props.items.length; }) };
            },
            template() { return html`<b>${this.state.n}</b>`; }
        });
        let el;
        const errs = catchErrors(() => { el = document.createElement(tag); el.items = [1, 2]; document.body.appendChild(el); });
        await frame();
        const text = el.querySelector('b') && el.querySelector('b').textContent;
        el.remove();
        assert.deepEqual(errs, []);
        assert.equal(calls.includes('no-props'), false, 'value function never ran without props');
        assert.equal(text, '2');
    });
    it('creating an options child with a linked field inside an effect does not subscribe that effect', () => {
        const tag = `r5-c3-${++seq}`;
        defineComponent(tag, {
            props: { v: 1 },
            data() { return { n: linked(() => this.props.v) }; },
            template() { return html`<b>${this.state.n}</b>`; }
        });
        let runs = 0, child;
        const dispose = createEffect(() => { runs++; if (!child) child = document.createElement(tag); });
        flushEffects();
        document.body.appendChild(child);
        child.state.n = 5;
        flushEffects();
        child.remove();
        if (typeof dispose === 'function') dispose(); else if (dispose && dispose.dispose) dispose.dispose();
        assert.equal(runs, 1, 'the creating effect ran once');
    });
});

describe('review r5 C16: cl-textarea follows the page after the user typed', function (it) {
    it('a page write after typing shows in the field', async () => {
        const el = document.createElement('cl-textarea');
        el.value = 'start';
        document.body.appendChild(el);
        await frame();
        const ta = el.querySelector('textarea');
        ta.value = 'typed';
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        await frame();
        el.value = '';
        await frame();
        const shown = el.querySelector('textarea').value;
        el.value = 'set by page';
        await frame();
        const shown2 = el.querySelector('textarea').value;
        el.remove();
        assert.equal(shown, '', 'cleared by the page');
        assert.equal(shown2, 'set by page');
    });
});

describe('review r5 C17: cl-code-runner add-file dialog', function (it) {
    it('the dialog box, not the host, is 360px wide', async () => {
        await import('../../ui/misc/code-runner.js');
        const el = document.createElement('cl-code-runner');
        el.files = { 'a.js': '1' };
        el.allowAddFiles = true;
        document.body.appendChild(el);
        await frame();
        el.addFile();
        await frame();
        const box = el.querySelector('.cl-add-dialog .cl-dialog');
        // computed, not the rect: the open animation scales the box
        const width = box && getComputedStyle(box).width;
        el.remove();
        assert.equal(width, '360px');
    });
});

describe('review r5 C1: a write to a linked field is not a read of it', function (it) {
    function def() {
        const tag = `r5-c1-${++seq}`;
        defineComponent(tag, class extends Component {
            static props = { value: '' };
            constructor(p) { super(p); this.state = { value: linked(() => this.props.value) }; }
            template() { return html`<b>${this.state.value}</b>`; }
        });
        return tag;
    }
    const loopErrors = () => {
        const errs = []; const oe = console.error;
        console.error = (...a) => { errs.push(String(a[0])); };
        return () => { console.error = oe; return errs.filter(e => /too many times|Max flush/.test(e)).length; };
    };
    it('an effect that only writes the field does not re-run when the field is written', () => {
        const el = mount(def()); let runs = 0;
        const e = createEffect(() => { runs++; el.state.value = 'reset'; });
        el.state.value = 'typed'; flushEffects();
        assert.equal(runs, 1, 'write-only effect ran once');
        assert.equal(el.state.value, 'typed', 'the later write stands');
        e.dispose(); el.remove();
    });
    it('an effect that only writes the field does not re-run on a prop change', () => {
        const el = mount(def()); let runs = 0;
        const e = createEffect(() => { runs++; el.state.value = 'reset'; });
        el.value = 'page'; flushEffects();
        assert.equal(runs, 1, 'write-only effect ran once');
        assert.equal(el.state.value, 'page', 'the prop change ended the written value');
        e.dispose(); el.remove();
    });
    it('"clear on form reset" runs once per reset and stays alive', async () => {
        const el = mount(def()); await frame();
        const form = createStore({ resets: 0 }); let runs = 0; const done = loopErrors();
        const e = createEffect(() => { runs++; void form.state.resets; el.state.value = ''; });
        flushEffects(); await frame();
        el.state.value = 'typed'; flushEffects(); await frame();
        const typed = el.state.value;
        form.state.resets++; flushEffects(); await frame();
        assert.equal(done(), 0, 'no loop-guard error');
        assert.equal(typed, 'typed'); assert.equal(el.state.value, ''); assert.equal(runs, 2);
        e.dispose(); el.remove();
    });
    it('a normalising effect (value = value.trim()) converges: an unchanged rewrite does not bump', async () => {
        const el = mount(def()); await frame(); let runs = 0; const done = loopErrors();
        const e = createEffect(() => { runs++; el.state.value = el.state.value.trim(); });
        el.state.value = ' a '; flushEffects(); await frame();
        assert.equal(done(), 0, 'no loop-guard error');
        assert.equal(el.state.value, 'a'); assert.ok(runs <= 4, 'converged: ' + runs);
        e.dispose(); el.remove();
    });
});

describe('review r5 C10: a throw in deps() on a write is logged, not thrown', function (it) {
    it('the write is refused and the field keeps the value it held', async () => {
        let fail = false;
        const tag = `r5-c10-${++seq}`;
        defineComponent(tag, class extends Component {
            static props = { v: 0 };
            constructor(p) { super(p); this.state = { x: linked(() => this.props.v, { deps: () => { if (fail) throw new Error('offline'); return [this.props.v]; } }) }; }
            template() { return html`<b>${this.state.x}</b>`; }
        });
        const el = mount(tag); await frame();
        el.state.x = 'held'; fail = true; let threw = null;
        const errs = []; const orig = console.error; console.error = (...a) => { errs.push(String(a[0])); };
        try { el.state.x = 'next'; } catch (e) { threw = e.message; } finally { console.error = orig; }
        const now = el.state.x; fail = false; el.remove();
        assert.equal(`threw=${threw} logged=${errs.some(m => m.includes('deps()'))} x=${now}`, 'threw=null logged=true x=held');
    });
});

describe('review r5 D3: children/slots settle a linked field, as a declared prop does', function (it) {
    const kids = `r5-d3k-${++seq}`, slots = `r5-d3s-${++seq}`;
    defineComponent(kids, class extends Component {
        constructor(p) { super(p); this.state = { x: linked(() => this.props.children) }; }
        template() { return html`<b>k</b>`; }
    });
    defineComponent(slots, class extends Component {
        constructor(p) { super(p); this.state = { x: linked(() => this.props.slots) }; }
        template() { return html`<b>s</b>`; }
    });
    for (const [tag, acc] of [[kids, 'children'], [slots, 'slots'], [kids, '_vdxChildren'], [slots, '_vdxSlots']]) {
        it(`${acc} A -> B -> A while detached ends the written value`, async () => {
            const host = document.createElement('div'); document.body.appendChild(host);
            const el = document.createElement(tag); host.appendChild(el); await frame();
            const A = el[acc], B = acc.toLowerCase().includes('slot') ? { x: [] } : [document.createTextNode('b')];
            el.state.x = 'held'; el.remove();
            el[acc] = B; el[acc] = A;
            host.appendChild(el); await frame();
            const w = isWritten(el.state, 'x'); host.remove();
            assert.equal(w, false);
        });
    }
});

const mountNow = (tag) => { const el = mount(tag); flushEffects(); return el; };
describe('plan D3b live', function (it) {
    for (const live of [true, false]) it(`store source, B then A in one tick, live=${live}: ${live ? 'the store wins' : 'the user value stands (documented)'}`, () => {
        const store = createStore({ v: 'A' }); const tag = `r5-live-a-${++seq}`;
        defineComponent(tag, class extends Component { static stores = { s: store };
            constructor(p) { super(p); this.state = { x: linked(() => this.stores.s.v, { deps: () => [this.stores.s.v], live }) }; }
            template() { return html`<b>${this.state.x}</b>`; } });
        const el = mountNow(tag); el.state.x = 'mine'; flushEffects();
        store.state.v = 'B'; store.state.v = 'A'; flushEffects();
        const got = el.state.x; el.remove();
        assert.equal(got, live ? 'A' : 'mine');
    });
    it('own-state source, B then A in one tick, live: the state wins', () => {
        const tag = `r5-live-b-${++seq}`;
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.state = { src: 'A', x: linked(() => this.state.src, { deps: () => [this.state.src], live: true }) }; }
            template() { return html`<b>${this.state.x}</b>`; } });
        const el = mountNow(tag); el.state.x = 'mine'; flushEffects();
        el.state.src = 'B'; el.state.src = 'A'; flushEffects();
        const got = el.state.x; el.remove();
        assert.equal(got, 'A');
    });
    it('an equal copy assigned to the source keeps the user value (round 4 equal-copy rule)', () => {
        const store = createStore({ v: [1, 2] }); const tag = `r5-live-c-${++seq}`;
        defineComponent(tag, class extends Component { static stores = { s: store };
            constructor(p) { super(p); this.state = { x: linked(() => this.stores.s.v.length, { deps: () => [[...this.stores.s.v]], live: true }) }; }
            template() { return html`<b>${this.state.x}</b>`; } });
        const el = mountNow(tag); el.state.x = 'mine'; flushEffects();
        store.state.v = [1, 2]; flushEffects();
        const got = el.state.x; el.remove();
        assert.equal(got, 'mine');
    });
    it('reset() ends the subscription: a later source write does not run deps()', () => {
        const store = createStore({ v: 'A' }); const tag = `r5-live-d-${++seq}`; let runs = 0;
        defineComponent(tag, class extends Component { static stores = { s: store };
            constructor(p) { super(p); this.state = { x: linked(() => this.stores.s.v, { deps: () => { runs++; return [this.stores.s.v]; }, live: true }) }; }
            template() { return html`<b>k</b>`; } });
        const el = mountNow(tag); el.state.x = 'mine'; resetLinked(el.state, 'x'); flushEffects();
        const before = runs; store.state.v = 'B'; flushEffects();
        const extra = runs - before; el.remove();
        assert.equal(extra, 0);
    });
    it('a removed component: a source write does not run its deps()', () => {
        const store = createStore({ v: 'A' }); const tag = `r5-live-e-${++seq}`; let runs = 0;
        defineComponent(tag, class extends Component { static stores = { s: store };
            constructor(p) { super(p); this.state = { x: linked(() => this.stores.s.v, { deps: () => { runs++; return [this.stores.s.v]; }, live: true }) }; }
            template() { return html`<b>k</b>`; } });
        const el = mountNow(tag); el.state.x = 'mine'; flushEffects(); el.remove(); flushEffects();
        const before = runs; store.state.v = 'B'; flushEffects();
        assert.equal(runs - before, 0);
    });
    it('a field released by a read (source changed while detached) runs no deps() on later source writes', () => {
        const store = createStore({ v: 'A' }); const tag = `r5-live-f-${++seq}`; let runs = 0;
        defineComponent(tag, class extends Component { static stores = { s: store };
            constructor(p) { super(p); this.state = { x: linked(() => this.stores.s.v, { deps: () => { runs++; return [this.stores.s.v]; }, live: true }) }; }
            template() { return html`<b>k</b>`; } });
        const el = mountNow(tag); el.state.x = 'mine'; flushEffects();
        el.remove(); store.state.v = 'B'; document.body.appendChild(el); flushEffects();
        const read = el.state.x;
        const before = runs; store.state.v = 'C'; flushEffects();
        const extra = runs - before; el.remove();
        assert.equal(`${read} ${extra}`, 'B 0');
    });
    it('P3: a user effect that loops through a live field is stopped and logged, as any effect loop (not red at ca0e97e: the loop exists without live)', async () => {
        const tag = `r5-live-g-${++seq}`;
        defineComponent(tag, class extends Component {
            constructor(p) { super(p); this.state = { src: 0, x: linked(() => this.state.src, { deps: () => [this.state.src], live: true }) }; }
            template() { return html`<b>${this.state.x}</b>`; } });
        const el = mountNow(tag); let runs = 0; let threw = null;
        const errs = []; const oe = console.error; console.error = (...a) => { errs.push(String(a[0])); };
        let e;
        try {
            e = createEffect(() => { runs++; const v = el.state.x; el.state.x = 'mine'; if (v === 'mine') el.state.src = runs; });
            flushEffects();
            const t0 = performance.now();
            while (!errs.some(m => /loop stopped/.test(m)) && performance.now() - t0 < 3000) await new Promise(r => setTimeout(r, 10));
        } catch (err) { threw = err.message; } finally { console.error = oe; }
        const logged = errs.some(m => /loop stopped/.test(m));
        if (e) e.dispose(); el.remove();
        assert.equal(`threw=${threw} logged=${logged} bounded=${runs < 2e7}`, 'threw=null logged=true bounded=true');
    });
});

const raf = () => new Promise(r => requestAnimationFrame(() => r()));
const macro = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { await raf(); await macro(); await raf(); await macro(); };
let boom = false;
defineComponent('pd-c3', class extends Component {
    static props = { v: 0, name: '' };
    propsChanged() { if (boom && this.props.name === 'X') throw new Error('X throws'); }
    template() { return html`<b>${this.props.v}</b>`; }
});
defineComponent('pd-p3', class extends Component {
    constructor(p) { super(p); this.state = { v: 0 }; }
    template() { return html`<pd-c3 name="X" v="${this.state.v}"></pd-c3><pd-c3 name="Y" v="${this.state.v}"></pd-c3><i title="${this.state.v}"></i>`; }
});
defineComponent('pd-r1', class extends Component {
    static props = { v: 0 };
    constructor(p) { super(p); this.state = { n: 0 }; }
    propsChanged() { flushSync(() => { this.state.n++; }); }
    template() { return html`<b>${this.props.v}${this.state.n}</b>`; }
});
defineComponent('pd-r0', class extends Component {
    constructor(p) { super(p); this.state = { v: 0, rows: Array.from({ length: 3000 }, (_, i) => i) }; }
    template() { return html`<div>${each(this.state.rows, i => html`<pd-r1 v="${this.state.v}"></pd-r1>`)}</div>`; }
});
let ownSeen = [];
defineComponent('pd-own', class extends Component {
    static props = { v: 0 };
    constructor(p) { super(p); this.state = { n: 0 }; }
    propsChanged() { flushSync(() => { this.state.n = this.props.v * 10; }); ownSeen.push(`title=${this.querySelector('b').title} text=${this.querySelector('b').textContent}`); }
    template() { return html`<b title="${this.state.n}">${this.state.n}</b>`; }
});
defineComponent('pd-own-p', class extends Component {
    constructor(p) { super(p); this.state = { v: 0 }; }
    template() { return html`<pd-own v="${this.state.v}"></pd-own>`; }
});
describe('review r5 D3b: live re-arms when a held field reconnects', function (it) {
    for (const viaGetter of [false, true]) {
        it(`removed and re-appended while held, a store going B -> A in one tick ends the user's value${viaGetter ? ' (deps reads a getter)' : ''}`, () => {
            const store = createStore({ v: 'A' }); const tag = `r5-rearm-${++seq}`;
            defineComponent(tag, class extends Component { static stores = { s: store };
                get src() { return this.stores.s.v; }
                constructor(p) { super(p); this.state = { x: linked(() => this.stores.s.v,
                    { deps: viaGetter ? () => [this.src] : () => [this.stores.s.v], live: true }) }; }
                template() { return html`<b>k</b>`; } });
            const el = mountNow(tag); el.state.x = 'mine'; flushEffects();
            el.remove(); document.body.appendChild(el); flushEffects();
            store.state.v = 'B'; store.state.v = 'A'; flushEffects();
            const got = el.state.x; el.remove();
            assert.equal(got, 'A');
        });
    }
});

describe('review r5 D10: one throwing or flushSync-ing propsChanged does not stop the commit', function (it) {
    it('a propsChanged that flushSyncs during a frame commit reads its own attribute current (flushSync guarantee)', async () => {
        const p = document.createElement('pd-own-p'); document.body.appendChild(p); await settle(); ownSeen = [];
        p.state.v = 1; await settle();
        p.remove();
        assert.equal(ownSeen[0], 'title=10 text=10');
    });
    it('a throwing propsChanged: the sibling and the native attribute commit in the same frame', async () => {
        const p = document.createElement('pd-p3'); document.body.appendChild(p); await settle();
        const [, y] = p.querySelectorAll('pd-c3'); const i = p.querySelector('i');
        const h = (e) => e.preventDefault(); window.addEventListener('error', h);
        boom = true; p.state.v = 1;
        await raf(); await macro();   // the first commit frame, nothing after it
        const got = `Y.v=${y.v} i.title=${i.title}`;
        boom = false; window.removeEventListener('error', h); await settle(); p.remove();
        assert.equal(got, 'Y.v=1 i.title=1');
    });
    it('3000 siblings calling flushSync from propsChanged: no stack overflow', async () => {
        const p = document.createElement('pd-r0'); document.body.appendChild(p); await settle();
        const errs = []; const h = (e) => { errs.push(String(e.message).slice(0, 60)); e.preventDefault(); }; window.addEventListener('error', h);
        const orig = console.error; let spins = 0;
        console.error = (...a) => { if (/still not quiet|nested more than/.test(String(a[0]))) spins++; else orig(...a); };
        p.state.v = 1; await settle();
        console.error = orig; window.removeEventListener('error', h); p.remove();
        assert.equal(`errors=${JSON.stringify(errs.slice(0, 1))} flushSync-spins=${spins}`, 'errors=[] flushSync-spins=0');
    });
});

describe('review r5 D2: one parent render is one prop batch per child', function (it) {
    it('a draft that stands for the new pair is kept when a parent template changes both props', async () => {
        const child = `r5-d2c-${++seq}`, parent = `r5-d2p-${++seq}`;
        defineComponent(child, class extends Component {
            static props = { value: 0, unit: 'm' };
            constructor(p) { super(p); this.state = {
                draft: linked(() => `${this.props.value}${this.props.unit}`, {
                    deps: () => [this.props.value, this.props.unit],
                    keep: (held) => held.replace(/\s+/g, '') === `${this.props.value}${this.props.unit}` }) }; }
            template() { return html`<i>${this.state.draft}</i>`; }
        });
        defineComponent(parent, new Function('Component', 'html', `return class extends Component {
            constructor(p) { super(p); this.state = { value: 1, unit: 'm' }; }
            template() { return html\`<${child} value="\${this.state.value}" unit="\${this.state.unit}"></${child}>\`; }
        }`)(Component, html));
        const p = mount(parent); await frame();
        const c = p.querySelector(child);
        c.state.draft = '2 km';
        p.state.value = 2; p.state.unit = 'km';
        await frame(); await frame();
        const got = `${c.props.value} ${c.props.unit} ${c.state.draft}`; p.remove();
        assert.equal(got, '2 km 2 km');
    });
    it('propsChanged runs after every prop of the render is stored (a handler reads the new sibling)', async () => {
        const child = `r5-d2s-${++seq}`, parent = `r5-d2q-${++seq}`; const seen = [];
        defineComponent(child, class extends Component {
            static props = { a: 0, b: 0 };
            propsChanged(name) { seen.push(`${name}:${this.props.a}/${this.props.b}`); }
            template() { return html`<i>${this.props.a}</i>`; }
        });
        defineComponent(parent, new Function('Component', 'html', `return class extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { return html\`<${child} a="\${this.state.n}" b="\${this.state.n}"></${child}>\`; }
        }`)(Component, html));
        const p = mount(parent); await frame(); seen.length = 0;
        p.state.n = 1; await frame(); await frame();
        p.remove();
        assert.equal(seen.join(' '), 'a:1/1 b:1/1');
    });
});

const d9Level = (tag, inner) => defineComponent(tag, class extends Component { static props = { v: 0 }; template() { return inner(this.props.v); } });
d9Level('r5-d9-l4', v => html`<s data-v="${v}">${v}</s>`);
d9Level('r5-d9-l3', v => html`<s data-v="${v}">${v}</s><r5-d9-l4 v="${v}"></r5-d9-l4>`);
d9Level('r5-d9-l2', v => html`<s data-v="${v}">${v}</s><r5-d9-l3 v="${v}"></r5-d9-l3>`);
d9Level('r5-d9-l1', v => html`<s data-v="${v}">${v}</s><r5-d9-l2 v="${v}"></r5-d9-l2>`);
defineComponent('r5-d9-l0', class extends Component {
    constructor(p) { super(p); this.state = { v: 0 }; }
    template() { return html`<s data-v="${this.state.v}">${this.state.v}</s><r5-d9-l1 v="${this.state.v}"></r5-d9-l1>`; }
});

describe('review r5 D9: the frame commit drains to quiet', function (it) {
    it('a value reaches depth 4 in the first frame after the write', async () => {
        const p = mount('r5-d9-l0'); await frame(); await frame();
        p.state.v = 1;
        for (let i = 0; i < 8; i++) await Promise.resolve();
        await new Promise(r => requestAnimationFrame(() => r()));
        const got = [...p.querySelectorAll('s')].map(s => `${s.textContent}/${s.dataset.v}`).join(' ');
        p.remove();
        assert.equal(got, '1/1 1/1 1/1 1/1 1/1');
    });
});

describe('review r5 D5: super.mounted() and the other lifecycle calls work from any subclass', function (it) {
    it('a subclass of a cl-* class calls super.mounted() / super.propsChanged() without error', async () => {
        const errs = []; const onErr = e => errs.push(e.message); window.addEventListener('error', onErr);
        const oe = console.error; console.error = (...a) => { errs.push(a.map(String).join(' ').slice(0, 160)); };
        const t1 = `r5-d5a-${++seq}`, t2 = `r5-d5b-${++seq}`;
        defineComponent(t1, class extends ClInputText { mounted() { super.mounted(); this.dataset.m = '1'; } });
        defineComponent(t2, class extends ClRating { propsChanged(p, v, o) { super.propsChanged(p, v, o); this.dataset.p = String(v); } });
        let got;
        try {
            const a = mount(t1); await frame();
            const b = mount(t2); await frame();
            b.value = 3; await frame();
            got = [a.dataset.m ?? null, b.dataset.p ?? null];
            a.remove(); b.remove();
        } finally { console.error = oe; window.removeEventListener('error', onErr); }
        assert.deepEqual([...got, errs.length], ['1', '3', 0]);
    });
    it('a component that declares no hook gains none (the chain walk stops at Component)', () => {
        const tag = `r5-d5c-${++seq}`;
        defineComponent(tag, class extends Component { template() { return html`<b></b>`; } });
        const el = mount(tag);
        const got = ['mounted', 'unmounted', 'afterRender', 'propsChanged'].map(m => typeof el[m]).join(' ');
        el.remove();
        assert.equal(got, 'undefined undefined undefined undefined');
    });
});

describe('review r5 D1: a bound <select> re-applies its value at every re-render, as 1.2', function (it) {
    defineComponent('r5-d1-pick', class extends Component {
        constructor(p) { super(p); this.state = { v: 'a', n: 0 }; }
        template() { return html`<i>${this.state.n}</i><select value="${this.state.v}"><option value="a">a</option><option value="b">b</option></select>`; }
    });
    defineComponent('r5-d1-empty', class extends Component {
        constructor(p) { super(p); this.state = { sel: '', n: 0 }; }
        template() { return html`<i>${this.state.n}</i><select value="${this.state.sel}"><option value="__new__">New</option><option value="">Unsaved</option></select>`; }
    });
    it('a pick the page never writes back shows the bound value after an unrelated re-render', async () => {
        const el = mount('r5-d1-pick'); await frame(); await frame();
        const sel = el.querySelector('select');
        sel.value = 'b'; sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true }));
        await frame();
        el.state.n++; await frame(); await frame();
        const got = sel.value; el.remove();
        assert.equal(got, 'a');
    });
    it("a select bound to '' rests on its value=\"\" option after an unrelated re-render (first render shows the first option)", async () => {
        const el = mount('r5-d1-empty'); await frame(); await frame();
        const sel = el.querySelector('select'); const first = sel.value;
        el.state.n++; await frame(); await frame();
        const got = `${first}|${sel.value}`; el.remove();
        assert.equal(got, '__new__|');
    });
});

async function mountWith(tag, props) {
    const el = document.createElement(tag);
    Object.assign(el, props);
    document.body.appendChild(el);
    await frame(); await frame();
    return el;
}

describe('review r5 C6a: cl-virtual-list writes no linked field in its constructor', function (it) {
    it('built with selectedIndex, a later selectedKey from the page is shown', async () => {
        const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
        const sel = el => el.querySelector('.virtual-list-item.selected')?.dataset.key ?? null;
        const el = await mountWith('cl-virtual-list', { items, keyFn: i => i.id, selectable: true, height: '300px', selectedIndex: 1 });
        const s0 = sel(el);
        el.selectedKey = 'c'; await frame(); await frame();
        const s1 = sel(el); el.remove();
        assert.deepEqual([s0, s1], ['b', 'c']);
    });
});

async function mountHost(state, tpl) {
    const tag = `r5-host-${++seq}`;
    defineComponent(tag, class extends Component {
        constructor(props) { super(props); this.state = { ...state }; }
        template() { return tpl(this); }
    });
    const el = mount(tag);
    await frame(); await frame();
    return el;
}

describe('review r5 D6: cl-calendar compares a Date by its time (a fresh equal Date each render is no change)', function (it) {
    it('CAL1 calendar value=${new Date(...)} (equal, fresh each render): the month the user navigated to', async () => {
        const h = await mountHost({ k: 0 }, host => html`<i>${host.state.k}</i>
            <cl-calendar inline="${true}" value="${new Date(2026, 2, 10)}"></cl-calendar>`);
        const c = h.querySelector('cl-calendar');
        const month = () => c.querySelector('.month-year-btn')?.textContent.trim();
        const m0 = month();
        c.querySelector('.nav-btn[title="Next month"]').click(); await frame();
        const m1 = month();
        h.state.k++; await frame(); await frame();
        const m2 = month();
        h.remove();
        assert.deepEqual([m0, m1, m2], ['March', 'April', 'April']);
    });
    it('CAL3 calendar value=${new Date(...)} fresh each render, no write-back: the user\'s pick after an unrelated parent render', async () => {
        const h = await mountHost({ k: 0 }, host => html`<i>${host.state.k}</i>
            <cl-calendar inline="${true}" value="${new Date(2026, 2, 10)}"></cl-calendar>`);
        const c = h.querySelector('cl-calendar');
        const day = n => [...c.querySelectorAll('.calendar-grid .day:not(.empty)')].find(d => d.textContent.trim() === String(n));
        const selected = () => c.querySelector('.calendar-grid .day.selected')?.textContent.trim() ?? null;
        day(20).click(); await frame();
        const s1 = selected();
        h.state.k++; await frame(); await frame();
        const s2 = selected();
        h.remove();
        assert.deepEqual([s1, s2], ['20', '20']);
    });
    it('CAL4 calendar (popup) value=${new Date(...)} fresh each render: half-typed text after an unrelated parent render', async () => {
        const h = await mountHost({ k: 0 }, host => html`<i>${host.state.k}</i>
            <cl-calendar value="${new Date(2026, 2, 10)}"></cl-calendar>`);
        const c = h.querySelector('cl-calendar');
        const input = c.querySelector('cl-input-mask input');
        const m = input.closest('cl-input-mask');
        input.focus(); await frame();
        // clear the field first (backspace x10), then type 0 4 1
        for (let i = 0; i < 10; i++) { input.setSelectionRange(input.value.length, input.value.length); input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })); await frame(); }
        for (const k of ['0', '4', '1']) {
            const pos = m.bufferIdxToDisplayPos(m.getNextEmptyBufferIdx());
            input.setSelectionRange(pos, pos);
            input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })); await frame();
        }
        const t1 = input.value.replace(/[^0-9]/g, '');
        h.state.k++; await frame(); await frame();
        const t2 = c.querySelector('cl-input-mask input').value.replace(/[^0-9]/g, '');
        h.remove();
        assert.equal(t2, t1, 'the half-typed text stands');   // the clear loop above leaves the old digits; only t2 === t1 matters
    });
});

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

describe('review r5 C12: cl-autocomplete commits a pending keystroke only while the typed text stands', function (it) {
    it('AC1 autocomplete: the page sets a different value while a keystroke debounce is pending', async () => {
        const changes = [];
        const h = await mountHost({ q: 'apple' }, host => html`
            <cl-autocomplete delay="${150}" value="${host.state.q}"
                on-change="${(e, v) => { changes.push(v); host.state.q = v; }}"></cl-autocomplete>`);
        const ac = h.querySelector('cl-autocomplete');
        const i = ac.querySelector('input');
        const f0 = i.value;
        i.value = 'applex'; fire(i, 'input');
        await wait(30);
        h.state.q = ''; await frame(); await frame();     // page clears it (a Clear button)
        const f1 = i.value;
        await wait(250); await frame(); await frame();
        const f2 = i.value, q2 = h.state.q;
        h.remove();
        assert.deepEqual([f1, f2, q2], ['', '', '']);
    });
    it('AC2 autocomplete: reset() while a keystroke debounce is pending', async () => {
        const ac = await mountWith('cl-autocomplete', { delay: 150, value: 'apple' });
        if (typeof ac.reset !== 'function') { ac.remove(); log('AC2', 'n/a'); return; }
        const changes = []; ac.addEventListener('change', e => changes.push(e.detail && e.detail.value));
        const i = ac.querySelector('input');
        i.value = 'applex'; fire(i, 'input'); await wait(30);
        ac.reset(); await frame(); await frame();
        const f1 = i.value;
        await wait(250); await frame(); await frame();
        const f2 = i.value, v2 = ac.state.value;
        ac.remove();
        assert.deepEqual([f1, f2, v2, changes], ['apple', 'apple', 'apple', []]);
    });
    it('C12: a page write while detached, with a keystroke debounce pending, stands after reconnect', async () => {
        const host = document.createElement('div'); document.body.appendChild(host);
        const ac = document.createElement('cl-autocomplete'); ac.delay = 150; ac.value = 'apple'; host.appendChild(ac); await settle();
        const i = ac.querySelector('input'); i.value = 'applex'; i.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(r => setTimeout(r, 30)); ac.remove(); ac.value = '';
        host.appendChild(ac); await new Promise(r => setTimeout(r, 300)); await settle();
        const got = `${ac.querySelector('input').value}|${ac.state.value}`; host.remove();
        assert.equal(got, '|');
    });
});

describe('review r5 C13: cl-code-runner reset(name)', function (it) {
    it('CR1 code-runner: reset("activeFile") keeps the edits; reset() follows the page tab', async () => {
        const r = await mountWith('cl-code-runner', { files: { 'a.js': 'A', 'b.js': 'B' }, activeFile: 'a.js' });
        await frame();
        const ta = () => r.querySelector('cl-code-editor textarea');
        ta().value = 'A-edited'; fire(ta(), 'input'); await frame();
        r.selectFile('b.js'); await frame(); await frame();
        r.reset('activeFile'); await frame(); await frame();
        const tabAfterNamed = r.querySelector('.cl-tab.active')?.textContent.trim();
        r.selectFile('a.js'); await frame(); await frame();
        const aText = ta().value;
        // and reset() with no name: does the tab follow the page's activeFile?
        r.selectFile('b.js'); await frame(); await frame();
        r.reset(); await frame(); await frame();
        const tabAfterAll = r.querySelector('.cl-tab.active')?.textContent.trim();
        r.remove();
        assert.deepEqual([tabAfterNamed, aText, tabAfterAll], ['a.js', 'A-edited', 'a.js']);
    });
    it('the Reset button is reset() with no name: the edits go and the tab follows the page', async () => {
        const r = await mountWith('cl-code-runner', { files: { 'a.js': 'A', 'b.js': 'B' }, activeFile: 'a.js' });
        await frame();
        const ta = () => r.querySelector('cl-code-editor textarea');
        ta().value = 'A-edited'; fire(ta(), 'input'); await frame();
        const errs = []; const onErr = e => { errs.push(e.message); e.preventDefault(); }; window.addEventListener('error', onErr);
        const btn = [...r.querySelectorAll('cl-button')].find(b => b.getAttribute('label') === 'Reset');
        (btn.querySelector('button') || btn).click(); await frame(); await frame();
        window.removeEventListener('error', onErr);
        const got = [ta().value, r.querySelector('.cl-tab.active')?.textContent.trim(), errs.length];
        r.remove();
        assert.deepEqual(got, ['A', 'a.js', 0]);
    });
});

describe('review r5 D8: cl-accordion reads multiple live, as 1.2', function (it) {
    it('the page turns multiple on while connected, then two tabs are clicked: both are open', async () => {
        const el = document.createElement('cl-accordion');
        el.tabs = [{ header: 'A', content: 'a' }, { header: 'B', content: 'b' }, { header: 'C', content: 'c' }];
        el.activeindex = -1;
        document.body.appendChild(el); await frame();
        el.multiple = true; await frame();
        const heads = () => [...el.querySelectorAll('.accordion-header, [class*="header"]')].filter(h => /^(A|B|C)$/.test(h.textContent.trim()));
        heads()[0].click(); await frame();
        heads()[1].click(); await frame();
        const open = [0, 1, 2].filter(i => el.isActive(i));
        el.remove();
        assert.deepEqual(open, [0, 1]);
    });
    // As 1.2 (measured on v1.2.0): the open tabs stand at the switch; the next click
    // applies the new mode to them
    const accRun = async (from, to) => {
        const a = document.createElement('cl-accordion');
        a.tabs = [{ header: 'A', content: 'a' }, { header: 'B', content: 'b' }, { header: 'C', content: 'c' }];
        a.multiple = from; document.body.appendChild(a); await frame();
        const heads = () => [...a.querySelectorAll('.accordion-header, [class*="header"]')].filter(h => /^(A|B|C)$/.test(h.textContent.trim()));
        const open = () => [0, 1, 2].filter(i => a.isActive(i));
        heads()[0].click(); await frame(); heads()[2].click(); await frame();
        a.multiple = to; await frame();
        const atSwitch = open();
        heads()[1].click(); await frame();
        const after = open(); a.remove();
        return [atSwitch, after];
    };
    it('multiple -> single: tabs 0 and 2 stay open at the switch, a click on 1 opens only 1', async () => {
        assert.deepEqual(await accRun(true, false), [[0, 2], [1]]);
    });
    it('single -> multiple: tab 2 stays open at the switch, a click on 1 adds it', async () => {
        assert.deepEqual(await accRun(false, true), [[2], [1, 2]]);
    });
});

describe('review r5 5.3: the documented limits of the props default (no live)', function (it) {
    it('a prop set A -> B -> A on the element ends the written value (the prop wins)', () => {
        const tag = `r5-lim-${++seq}`;
        defineComponent(tag, class extends Component { static props = { v: 'A' };
            constructor(p) { super(p); this.state = { x: linked(() => this.props.v) }; }
            template() { return html`<b>${this.state.x}</b>`; } });
        const el = mountNow(tag); el.state.x = 'mine';
        el.v = 'B'; el.v = 'A';
        const got = el.state.x; el.remove();
        assert.equal(got, 'A');
    });
    for (const where of ['connected', 'detached']) {
        it(`a store going A -> B -> A in one tick, ${where}: the user's value stands`, () => {
            const store = createStore({ v: 'A' }); const tag = `r5-lim-${++seq}`;
            defineComponent(tag, class extends Component { static stores = { s: store };
                constructor(p) { super(p); this.state = { x: linked(() => this.stores.s.v) }; }
                template() { return html`<b>${this.state.x}</b>`; } });
            const el = mountNow(tag); el.state.x = 'mine'; flushEffects();
            if (where === 'detached') el.remove();
            store.state.v = 'B'; store.state.v = 'A'; flushEffects();
            const got = el.state.x; el.remove();
            assert.equal(got, 'mine');
        });
        it(`own state going A -> B -> A in one tick, ${where}: the user's value stands`, () => {
            const tag = `r5-lim-${++seq}`;
            defineComponent(tag, class extends Component {
                constructor(p) { super(p); this.state = { src: 'A', x: linked(() => this.state.src) }; }
                template() { return html`<b>${this.state.x}</b>`; } });
            const el = mountNow(tag); el.state.x = 'mine'; flushEffects();
            if (where === 'detached') el.remove();
            el.state.src = 'B'; el.state.src = 'A'; flushEffects();
            const got = el.state.x; el.remove();
            assert.equal(got, 'mine');
        });
    }
    it("a parent's state going A -> B -> A in one tick: the template delivers no change, the user's value stands", async () => {
        const child = `r5-limc-${++seq}`, parent = `r5-limp-${++seq}`;
        defineComponent(child, class extends Component { static props = { v: 'A' };
            constructor(p) { super(p); this.state = { x: linked(() => this.props.v) }; }
            template() { return html`<b>${this.state.x}</b>`; } });
        defineComponent(parent, new Function('Component', 'html', `return class extends Component {
            constructor(p) { super(p); this.state = { v: 'A' }; }
            template() { return html\`<${child} v="\${this.state.v}"></${child}>\`; }
        }`)(Component, html));
        const p = mount(parent); await frame(); await frame();
        const c = p.querySelector(child); c.state.x = 'held'; await frame();
        p.state.v = 'B'; p.state.v = 'A'; await frame(); await frame();
        const got = c.querySelector('b').textContent; p.remove();
        assert.equal(got, 'held');
    });
});

describe('review r5 D9: the frame-commit hook does not depend on module order', function (it) {
    it('a page whose first import is template-renderer.js loads and drains a three-level update in one frame (the drain, not one apply)', async () => {
        const iframe = document.createElement('iframe');
        const base = new URL('../../', import.meta.url).href;
        iframe.srcdoc = `<script type=module>
            try {
                await import('${base}lib/core/template-renderer.js');
                const fw = await import('${base}lib/framework.js');
                fw.defineComponent('r5-ord-l2', class extends fw.Component { static props = { v: 0 }; template() { return fw.html\`<s>\${this.props.v}</s>\`; } });
                fw.defineComponent('r5-ord-l1', class extends fw.Component { static props = { v: 0 }; template() { return fw.html\`<r5-ord-l2 v="\${this.props.v}"></r5-ord-l2>\`; } });
                fw.defineComponent('r5-ord-l0', class extends fw.Component { constructor(p) { super(p); this.state = { v: 0 }; } template() { return fw.html\`<r5-ord-l1 v="\${this.state.v}"></r5-ord-l1>\`; } });
                const el = document.createElement('r5-ord-l0'); document.body.appendChild(el);
                await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
                el.state.v = 1; for (let i = 0; i < 8; i++) await Promise.resolve();
                await new Promise(r => requestAnimationFrame(() => r()));
                parent.postMessage({ r5ord: el.querySelector('s').textContent }, '*');
            } catch (e) { parent.postMessage({ r5ord: 'threw: ' + e.message }, '*'); }
        <\/script>`;
        const got = await new Promise((resolve) => {
            const on = (e) => { if (e.data && 'r5ord' in e.data) { window.removeEventListener('message', on); resolve(e.data.r5ord); } };
            window.addEventListener('message', on);
            setTimeout(() => resolve('timeout'), 5000);
            document.body.appendChild(iframe);
        });
        iframe.remove();
        assert.equal(got, '1');
    });
});
