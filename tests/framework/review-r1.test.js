/**
 * Fixes from review round 1 of the 1.3 branch (triage run 2026-11-30-v1x-path-review-r1).
 * Each row is red on d12839a.
 */
import { describe, assert } from './test-runner.js';
import * as F from '../../lib/framework.js';
import { createAnchoredOverlay } from '../../lib/overlay.js';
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
    // Appended straight into the DOM, so the select's binding does not re-run.
    // Re-derived under review r5's D1: no pause - the option-list observer
    // re-applies the bound value over a pick the page never wrote back.
    const append = (sel, v) => sel.appendChild(new Option(v, v));
    it("an option added later re-applies the bound value over a pick never written back", async () => {
        const el = await mountSelect({ initial: 'a', picked: null, opts: ['a', 'b'] });
        const sel = el.querySelector('select');
        sel.value = 'b';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        await tick();
        append(sel, 'c');
        await tick();
        const got = [sel.value, el.state.picked]; el.remove();
        assert.deepEqual(got, ['a', 'b'], 'select, state.picked after an option is appended');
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


