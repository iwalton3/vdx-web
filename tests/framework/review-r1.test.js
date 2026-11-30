/**
 * Fixes from review round 1 of the 1.3 branch (triage run 2026-11-30-v1x-path-review-r1).
 * Each row is red on d12839a.
 */
import { describe, assert } from './test-runner.js';
import * as F from '../../lib/framework.js';
import { createAnchoredOverlay } from '../../lib/overlay.js';
import { trackedScrollerCount } from '../../lib/core/dom-move.js';
import { instantiateTemplate } from '../../lib/core/template-renderer.js';
import '../../ui/form/input-mask.js';
import '../../ui/form/slider.js';
const { reactive, createEffect, defineComponent, Component, html, each } = F;

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));

describe('review r1: reactivity', function (it) {
    it('a same-value write through a class setter wakes no reader', async () => {
        class Temp { constructor() { this._c = 5; } get c() { return this._c; } set c(v) { this._c = v; } }
        const s = reactive({ t: new Temp() });
        let runs = 0;
        createEffect(() => { s.t.c; runs++; });
        await tick();
        const before = runs;
        s.t.c = 5;
        await tick();
        assert.equal(runs - before, 0, 're-runs after writing the same value through the setter');
    });
    it('a new own key still wakes readers, even when its value is undefined', async () => {
        const s = reactive({});
        let keys = -1;
        createEffect(() => { keys = Object.keys(s).length; });
        await tick();
        s.k = undefined;
        await tick();
        assert.equal(keys, 1, 'Object.keys after adding k = undefined');
    });
});

describe('review r1: overlay', function (it) {
    function setup() {
        const host = document.createElement('div');
        host.innerHTML = '<button>a</button><div class="p">panel</div>';
        document.body.appendChild(host);
        const ov = createAnchoredOverlay(host, { anchor: host.firstChild, panel: () => host.querySelector('.p') });
        return { host, ov };
    }
    it('open() after the host unmounted arms nothing', async () => {
        const { host, ov } = setup();
        ov.destroy();      // what the owner's unmounted() does
        host.remove();     // the open() below resolves after the unmount
        ov.open();
        const open = ov.isOpen; ov.close();
        assert.equal(open, false, 'isOpen after open() on a detached panel');
    });
    it('open() after a reconnect still re-arms', async () => {
        const { host, ov } = setup();
        ov.destroy(); host.remove(); document.body.appendChild(host);
        ov.open();
        const open = ov.isOpen; ov.close(); host.remove();
        assert.equal(open, true, 'isOpen after destroy, reconnect, open');
    });
});

describe('review r1: parser', function (it) {
    it('whitespace after ${} inside the quotes still passes the value to a prop', async () => {
        class Child extends Component { static props = { items: null }; template() { return html`<i></i>`; } }
        defineComponent('rr1-child', Child);
        class Parent extends Component {
            template() {
                return html`<rr1-child items="${[1, 2]} "></rr1-child><rr1-child items="${[3]}
                    "></rr1-child>`;
            }
        }
        defineComponent('rr1-parent', Parent);
        const el = document.createElement('rr1-parent');
        document.body.appendChild(el);
        await tick();
        const got = [...el.querySelectorAll('rr1-child')].map(c => Array.isArray(c.props.items));
        el.remove();
        assert.deepEqual(got, [true, true], 'items is an array in both');
    });
});

describe('review r1: store after dispose()', function (it) {
    class Cart extends F.Store {
        constructor() { super(); this.state = { items: [{ price: 2 }] }; }
        get total() { return this.state.items.reduce((s, i) => s + i.price, 0); }
        get label() { return 'cart'; }
    }
    it('a getter read before dispose() returns undefined after it', () => {
        const c = new Cart();
        const before = c.total;
        c.dispose();
        assert.deepEqual([before, c.total], [2, undefined], 'total before, after dispose');
    });
    it('a getter with no reactive dependency returns undefined after dispose()', () => {
        const c = new Cart();
        c.label;
        c.dispose();
        assert.equal(c.label, undefined, 'label after dispose');
    });
    it('dispose() adds no enumerable key', () => {
        const c = new Cart();
        c.dispose();
        assert.deepEqual(Object.keys(c), ['items'], 'Object.keys after dispose');
    });
});

describe('review r1: moved-scroller tracking', function (it) {
    it('a removed scroller is pruned by the next scroll anywhere', async () => {
        const docScroll = () => document.dispatchEvent(new Event('scroll'));
        docScroll();
        const base = trackedScrollerCount();
        const el = document.createElement('div');
        el.style.cssText = 'height:20px;overflow:auto';
        el.innerHTML = '<div style="height:200px"></div>';
        document.body.appendChild(el);
        el.scrollTop = 50;
        await tick(50);
        const tracked = trackedScrollerCount() - base;
        el.remove();
        docScroll();
        assert.deepEqual([tracked, trackedScrollerCount() - base], [1, 0], 'tracked after scroll, after remove + document scroll');
    });
});

describe('review r1: svg', function (it) {
    // Red at a495124 is a hang (synchronous loop in fixSvgNamespace), taken out of
    // process under a shell timeout - see the C4 commit.
    it('a nested static element in a dynamic <svg> renders in the SVG namespace', async () => {
        class S extends Component { template() { return html`<svg width="${20}"><g><circle r="5"/></g></svg>`; } }
        defineComponent('rr1-svg', S);
        const el = document.createElement('rr1-svg');
        document.body.appendChild(el);
        await tick();
        const g = el.querySelector('g'), c = g && g.querySelector('circle');
        const NS = 'http://www.w3.org/2000/svg';
        const got = [g?.namespaceURI === NS, c?.namespaceURI === NS, g?.children.length];
        el.remove();
        assert.deepEqual(got, [true, true, 1], 'g and circle SVG, g holds one child');
    });
});

describe('review r1: model-filter previous text', function (it) {
    const lettersOnly = (next, prev) => /^[a-z]*$/.test(next) ? next : prev;
    const digitsOnly = (next, prev) => /^[0-9]*$/.test(next) ? next : prev;
    function mount(tpl) {
        const { fragment } = instantiateTemplate(tpl._compiled, tpl._values, null);
        const el = fragment.querySelector('input');
        document.body.append(fragment);
        return el;
    }
    it('a rejected IME edit restores the bound text', async () => {
        const el = mount(html`<input value="${'saved'}" model-filter="${lettersOnly}">`);
        el.dispatchEvent(new CompositionEvent('compositionstart'));
        el.value = 'saved漢';
        el.dispatchEvent(new CompositionEvent('compositionend'));
        const got = el.value; el.remove();
        assert.equal(got, 'saved', 'field after a rejected composition');
    });
    it('a rejected scripted input restores what the binding last wrote', async () => {
        class Host extends Component {
            constructor() { super(); this.state = { v: '1' }; }
            template() { return html`<input value="${this.state.v}" model-filter="${digitsOnly}">`; }
        }
        defineComponent('rr1-filter-host', Host);
        const host = document.createElement('rr1-filter-host');
        document.body.appendChild(host);
        await tick();
        host.state.v = '123';
        await tick();
        const el = host.querySelector('input');
        const bound = el.value;
        el.value = 'abc';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        const got = el.value; host.remove();
        assert.deepEqual([bound, got], ['123', '123'], 'bound text, field after a rejected scripted input');
    });
});

describe('review r1: cl-input-mask paste', function (it) {
    for (const [text, want] of [['5551234567', '5551234567'], ['+1 (555) 123-4567', '5551234567'], ['555-123-4567', '5551234567']]) {
        it(`"${text}" into +1 (999) 999-9999 walks the mask by position`, async () => {
            const el = document.createElement('cl-input-mask');
            el.mask = '+1 (999) 999-9999';
            document.body.appendChild(el);
            await tick();
            el.bufferFromText(text);
            const got = el.getRawValue(); el.remove();
            assert.equal(got, want, 'raw value');
        });
    }
});

describe('review r1: range is written on every render', function (it) {
    it('a raw range clamped by a low max heals when max is raised', async () => {
        class R extends Component {
            constructor() { super(); this.state = { v: 150, max: 100, tick: 0 }; }
            template() { return html`<input type="range" value="${this.state.v}" min="0" max="${this.state.max}"><b>${this.state.tick}</b>`; }
        }
        defineComponent('rr1-range', R);
        const el = document.createElement('rr1-range');
        document.body.appendChild(el);
        await tick();
        el.state.max = 300;
        await tick();
        el.state.tick++;   // an unrelated re-render: value is applied before max
        await tick();
        const got = el.querySelector('input').value; el.remove();
        assert.equal(got, '150', 'DOM value after max 100 -> 300 and a re-render');
    });
    it('cl-slider: value 150 shows once max is raised past it', async () => {
        const el = document.createElement('cl-slider');
        el.max = 100; el.value = 150;
        document.body.appendChild(el);
        await tick();
        el.max = 300; await tick();
        el.max = 301; await tick();
        const input = el.querySelector('input');
        const got = [input.value, input.getAttribute('aria-valuenow')]; el.remove();
        assert.deepEqual(got, ['150', '150'], 'DOM value, aria-valuenow');
    });
});

describe('review r1: bound <select>', function (it) {
    let n = 0;
    async function mountSelect(state) {
        const tag = `rr1-select-${++n}`;
        class S extends Component {
            constructor() { super(); this.state = state; }
            template() {
                return html`<select value="${this.state.initial}" on-change="${e => { this.state.picked = e.target.value; }}">${
                    each(this.state.opts, o => html`<option value="${o}">${o}</option>`)}</select>`;
            }
        }
        defineComponent(tag, S);
        const el = document.createElement(tag);
        document.body.appendChild(el);
        await tick();
        return el;
    }
    // Appended straight into the DOM, so the select's binding does not re-run (a
    // re-render of its own template re-applies the bound value, as on main).
    const append = (sel, v) => sel.appendChild(new Option(v, v));
    it("keeps the user's pick when an option is added later", async () => {
        const el = await mountSelect({ initial: 'a', picked: null, opts: ['a', 'b'] });
        const sel = el.querySelector('select');
        sel.value = 'b';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        await tick();
        append(sel, 'c');
        await tick();
        const got = [sel.value, el.state.picked]; el.remove();
        assert.deepEqual(got, ['b', 'b'], 'select, state.picked after an option is appended');
    });
    it('a bound value no option matches shows blank', async () => {
        const el = await mountSelect({ initial: 'zzz', picked: null, opts: ['a', 'b'] });
        const got = el.querySelector('select').selectedIndex; el.remove();
        assert.equal(got, -1, 'selectedIndex');
    });
    it('the bound option takes effect when it arrives late', async () => {
        const el = await mountSelect({ initial: 'c', picked: null, opts: ['a', 'b'] });
        append(el.querySelector('select'), 'c');
        await tick();
        const got = el.querySelector('select').value; el.remove();
        assert.equal(got, 'c', 'select after option c is appended');
    });
});

describe('review r1: a prop changed while detached', function (it) {
    it('reaches propsChanged once, at reconnect, before the render', async () => {
        const log = [];
        class P extends Component {
            static props = { label: 'a' };
            propsChanged(prop, value, old) { log.push(`changed ${prop} ${old}->${value} dom:${this.textContent}`); }
            template() { log.push(`render ${this.props.label}`); return html`<i>${this.props.label}</i>`; }
        }
        defineComponent('rr1-detached', P);
        const el = document.createElement('rr1-detached');
        document.body.appendChild(el);
        await tick();
        el.remove();
        log.length = 0;
        el.label = 'b';
        el.label = 'c';
        document.body.appendChild(el);
        await tick();
        const text = el.textContent; el.remove();
        assert.deepEqual([log.filter(l => l.startsWith('changed')), log.findIndex(l => l.startsWith('changed')) < log.findIndex(l => l.startsWith('render')), text],
            [['changed label a->c dom:'], true, 'c'], 'propsChanged calls, before the render, text');
    });
    it('a prop set back to its value at disconnect is not delivered', async () => {
        let calls = 0;
        class Q extends Component {
            static props = { label: 'a' };
            propsChanged() { calls++; }
            template() { return html`<i>${this.props.label}</i>`; }
        }
        defineComponent('rr1-detached-aba', Q);
        const el = document.createElement('rr1-detached-aba');
        document.body.appendChild(el);
        await tick();
        el.remove();
        el.label = 'b'; el.label = 'a';
        document.body.appendChild(el);
        await tick();
        el.remove();
        assert.equal(calls, 0, 'propsChanged calls');
    });
});
