/**
 * C1 harness (triage/2026-11-30-v1x-path-review-r2/plan.md): one table of
 * cl-* controllables, each driven through its DOM only, so the same file runs
 * on an older tree for comparison. Per component: a user action, a display
 * read, and values A (the page's), U (the user's), B (a changed prop).
 *
 * Checks: rt round trip through the change event; eq an equal re-pass keeps U;
 * chg a changed prop replaces U; move a move keeps U; aba A->B->A shows A;
 * det a prop changed while detached shows at reattach (no throw);
 * lit a literal attribute keeps U across a page re-render; reset (reset(name),
 * or resetControllable(name) on an older tree) re-adopts A.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component } from '../../lib/framework.js';
import '../../ui/panel/stepper.js';
import '../../ui/panel/fieldset.js';
import '../../ui/form/rating.js';
import '../../ui/form/slider.js';
import '../../ui/misc/colorpicker.js';
import '../../ui/selection/segmented.js';
import '../../ui/selection/chips.js';
import '../../ui/panel/accordion.js';
import '../../ui/data/datatable.js';
import '../../ui/data/tree.js';
import '../../ui/form/input-mask.js';
import '../../ui/form/inplace.js';
import '../../ui/form/otp.js';
import '../../ui/form/code-editor.js';
import '../../ui/misc/code-runner.js';
import '../../ui/data/virtual-list.js';
import '../../ui/selection/autocomplete.js';
import '../../ui/form/input-text.js';
import '../../ui/form/input-password.js';
import '../../ui/form/input-search.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

export const SPECS = [
    {
        tag: 'cl-stepper', prop: 'activeIndex', base: { steps: [{ label: 'a' }, { label: 'b' }, { label: 'c' }] },
        A: 0, U: 2, B: 1, lit: ['active-index="0"', 0],
        extract: v => v.step,
        user: async el => { el.querySelectorAll('.step-item')[2].click(); },
        show: el => [...el.querySelectorAll('.step-item')].findIndex(s => s.classList.contains('active'))
    },
    {
        // A boolean has two values, so B differs from A by raw value only
        // ('false' vs false): a changed prop that still means "open"
        tag: 'cl-fieldset', prop: 'collapsed', base: { legend: 'L', toggleable: true },
        A: false, U: true, B: 'false', lit: ['collapsed="false"', false],
        user: async el => { el.querySelector('legend').click(); },
        show: el => el.querySelector('.fieldset-content').classList.contains('collapsed'),
        shows: v => v === true || v === 'true' || v === ''
    },
    {
        tag: 'cl-rating', prop: 'value', base: {}, A: 1, U: 4, B: 2, lit: ['value="1"', 1],
        user: async el => { el.querySelectorAll('.hit-full')[3].click(); },
        show: el => Number(el.querySelector('[role="slider"]').getAttribute('aria-valuenow'))
    },
    {
        tag: 'cl-slider', prop: 'value', base: { min: 0, max: 100 }, A: 10, U: 30, B: 20, lit: ['value="10"', 10],
        user: async el => { const r = el.querySelector('input[type="range"]'); r.value = '30'; fire(r, 'input'); fire(r, 'change'); },
        show: el => Number(el.querySelector('input[type="range"]').value)
    },
    {
        tag: 'cl-colorpicker', prop: 'value', base: { inline: true }, hostAttrs: 'inline', A: '#000000', U: '#ff0000', B: '#00ff00',
        lit: ['value="#000000"', '#000000'],
        user: async el => { const c = el.querySelector('input[type="color"]'); c.value = '#ff0000'; fire(c, 'input'); fire(c, 'change'); },
        show: el => el.querySelector('.color-hex').textContent.trim()
    },
    {
        tag: 'cl-segmented', prop: 'value', base: { options: ['On', 'Off', 'Auto'] }, A: 'On', U: 'Auto', B: 'Off',
        lit: ['value="On"', 'On'],
        user: async el => { [...el.querySelectorAll('.seg-option')].find(b => b.textContent.trim() === 'Auto').click(); },
        show: el => el.querySelector('.seg-option.active')?.textContent.trim() ?? null
    },
    {
        tag: 'cl-chips', prop: 'value', base: {}, A: ['a', 'b'], U: ['b'], B: ['c'],
        user: async el => { el.querySelector('.chip-remove').click(); },
        show: el => [...el.querySelectorAll('.chip')].map(c => c.textContent.replace('×', '').trim())
    },
    {
        tag: 'cl-accordion', prop: 'activeindex',
        base: { tabs: [{ header: 'a', content: 'a' }, { header: 'b', content: 'b' }, { header: 'c', content: 'c' }] },
        A: 0, U: 2, B: 1, lit: ['activeindex="0"', 0],
        user: async el => { el.querySelectorAll('.accordion-header')[2].click(); },
        show: el => [...el.querySelectorAll('.accordion-tab')].findIndex(s => s.classList.contains('active'))
    },
    {
        tag: 'cl-datatable', prop: 'sortfield',
        base: { value: [{ a: 2, b: 1, c: 3 }, { a: 1, b: 2, c: 1 }],
                columns: ['a', 'b', 'c'].map(f => ({ field: f, header: f.toUpperCase(), sortable: true })) },
        A: 'a', U: 'b', B: 'c', lit: ['sortfield="a"', 'a'],
        extract: undefined, event: 'sort', fromEvent: d => d.field,
        user: async el => { el.querySelectorAll('th[role="columnheader"]')[1].click(); },
        show: el => { const th = [...el.querySelectorAll('th[role="columnheader"]')].find(t => t.getAttribute('aria-sort') !== 'none'); return th ? th.textContent.trim()[0].toLowerCase() : null; }
    },
    {
        // Keys 0 and '' are real keys (L-TREE0, owner TREE-EMPTY)
        tag: 'cl-tree', prop: 'selection',
        base: { selectionmode: 'single', value: [{ key: 0, label: 'zero' }, { key: '', label: 'empty' }, { key: 'x', label: 'x' }] },
        A: 0, U: 'x', B: '',
        user: async el => { [...el.querySelectorAll('.node-content')][2].click(); },
        show: el => { const s = el.querySelector('.node-content.selected .node-label'); return s ? ({ zero: 0, empty: '', x: 'x' })[s.textContent.trim()] : null; }
    },
    {
        // The buffer is a draft; a complete value is the user's value (change on blur)
        tag: 'cl-input-mask', prop: 'value', base: { mask: '999-999' }, A: '111-111', U: '456-789', B: '222-222',
        lit: ['value="111-111"', '111-111'],
        user: async el => { const i = el.querySelector('input'); i.value = '456789'; fire(i, 'input'); i.dispatchEvent(new Event('blur')); },
        show: el => el.querySelector('input').value
    },
    {
        tag: 'cl-inplace', prop: 'value', base: {}, A: 'a', U: 'typed', B: 'b', lit: ['value="a"', 'a'],
        user: async el => {
            el.querySelector('.cl-inplace.display').click();
            await frame();
            const i = el.querySelector('.inplace-input');
            i.value = 'typed';
            i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        },
        show: el => el.querySelector('.cl-inplace')?.textContent.trim()
    },
    {
        tag: 'cl-otp', prop: 'value', base: { length: 4 }, A: '1111', U: '9111', B: '2222', lit: ['value="1111"', '1111'],
        user: async el => { const b = el.querySelector('.otp-box'); b.value = '9'; fire(b, 'input'); },
        show: el => [...el.querySelectorAll('.otp-box')].map(b => b.value).join('')
    },
    {
        tag: 'cl-code-editor', prop: 'value', base: {}, A: 'a', U: 'typed', B: 'b', lit: ['value="a"', 'a'],
        user: async el => { const ta = el.querySelector('textarea'); ta.value = 'typed'; fire(ta, 'input'); },
        show: el => el.querySelector('textarea').value
    },
    {
        // change carries { files } (no value) after a 550ms debounce
        tag: 'cl-code-runner', prop: 'files', base: {},
        A: { 'index.html': '<p>a</p>' }, U: { 'index.html': 'typed' }, B: { 'index.html': '<p>b</p>' },
        fromEvent: d => d.files, settle: 700,
        user: async el => { const ta = el.querySelector('textarea'); ta.value = 'typed'; fire(ta, 'input'); },
        show: el => ({ 'index.html': el.querySelector('textarea').value })
    },
    {
        tag: 'cl-virtual-list', prop: 'selectedKey',
        base: { items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], keyFn: i => i.id, selectable: true, height: '300px' },
        A: 'a', U: 'c', B: 'b', event: 'select', fromEvent: d => d.key,
        user: async el => { el.querySelector('.virtual-list-item[data-key="c"]').click(); },
        show: el => el.querySelector('.virtual-list-item.selected')?.dataset.key ?? null
    },
    {
        tag: 'cl-autocomplete', prop: 'value', base: { delay: 0, suggestions: [] }, A: 'a', U: 'typed', B: 'b',
        lit: ['value="a"', 'a'], settle: 40,
        user: async el => { const i = el.querySelector('input'); i.value = 'typed'; fire(i, 'input'); },
        show: el => el.querySelector('input').value
    },
    ...['cl-input-text', 'cl-input-password', 'cl-input-search'].map(tag => ({
        tag, prop: 'value', base: {}, A: 'a', U: 'typed', B: 'b', lit: ['value="a"', 'a'],
        user: async el => { const i = el.querySelector('input'); i.value = 'typed'; fire(i, 'input'); },
        show: el => el.querySelector('input').value
    })),
];

const same = (spec, got, want) => JSON.stringify(got) === JSON.stringify(spec.shows ? spec.shows(want) : want);
const copy = v => (Array.isArray(v) ? [...v] : v && typeof v === 'object' ? { ...v } : v);

async function mountWith(tag, props) {
    const el = document.createElement(tag);
    Object.assign(el, props);
    document.body.appendChild(el);
    await frame();
    return el;
}

let hostSeq = 0;

/** Run every check for one spec; returns { check: 'ok' | 'got <x>' | 'n/a' }. */
export async function runSpec(spec) {
    const out = {};
    const record = (name, ok, got) => { out[name] = ok ? 'ok' : `got ${JSON.stringify(got)}`; };
    const user = async el => {
        await spec.user(el);
        await frame();
        if (spec.settle) await new Promise(r => setTimeout(r, spec.settle));
    };

    // rt: host passes A and writes the event's value back
    {
        const tag = `ctlh-rt-${++hostSeq}`;
        const attr = spec.prop.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
        // Modes are read once (C2), so a host gives them at the first render
        const s = [`<${spec.tag} ${spec.hostAttrs || ''} ${attr}="`, `" on-${spec.event || 'change'}="`, `"></${spec.tag}>`];
        s.raw = s;
        class H extends Component {
            constructor(p) { super(p); this.state = { v: copy(spec.A) }; }
            template() {
                return html(s, this.state.v, (e) => {
                    const d = spec.fromEvent ? spec.fromEvent(e.detail || {}) : e.detail ? e.detail.value : undefined;
                    // an inner component's own change bubbling out carries no value of ours
                    if (d !== undefined) this.state.v = spec.extract ? spec.extract(d) : d;
                });
            }
        }
        // Base props (not the value) go on after mount, outside the template
        defineComponent(tag, H);
        const h = document.createElement(tag);
        document.body.appendChild(h);
        const el = h.querySelector(spec.tag);
        Object.assign(el, spec.base);
        await frame();
        await user(el);
        await frame();
        record('rt', same(spec, spec.show(el), spec.U), spec.show(el));
        h.remove();
    }

    // eq, chg: standalone element
    {
        const el = await mountWith(spec.tag, { ...spec.base, [spec.prop]: copy(spec.A) });
        await user(el);
        el[spec.prop] = copy(spec.A);
        await frame();
        record('eq', same(spec, spec.show(el), spec.U), spec.show(el));
        el[spec.prop] = copy(spec.B);
        await frame();
        record('chg', same(spec, spec.show(el), spec.B), spec.show(el));
        el.remove();
    }

    // move
    {
        const el = await mountWith(spec.tag, { ...spec.base, [spec.prop]: copy(spec.A) });
        await user(el);
        const parent = el.parentNode;
        el.remove();
        parent.appendChild(el);
        await frame();
        record('move', same(spec, spec.show(el), spec.U), spec.show(el));
        el.remove();
    }

    // aba: user, then the page goes to B and back to A
    {
        const el = await mountWith(spec.tag, { ...spec.base, [spec.prop]: copy(spec.A) });
        await user(el);
        el[spec.prop] = copy(spec.B);
        await frame();
        el[spec.prop] = copy(spec.A);
        await frame();
        record('aba', same(spec, spec.show(el), spec.A), spec.show(el));
        el.remove();
    }

    // det: user, detach, the page changes it, reattach -> the page's value
    {
        const el = await mountWith(spec.tag, { ...spec.base, [spec.prop]: copy(spec.A) });
        await user(el);
        const parent = el.parentNode;
        el.remove();
        let threw = null;
        try { el[spec.prop] = copy(spec.B); } catch (e) { threw = e.message; }
        parent.appendChild(el);
        await frame();
        record('det', !threw && same(spec, spec.show(el), spec.B), threw ? `threw ${threw}` : spec.show(el));
        el.remove();
    }

    // lit: a literal attribute, the user changes it, the page re-renders
    if (spec.lit) {
        const tag = `ctlh-lit-${++hostSeq}`;
        const s = [`<${spec.tag} ${spec.hostAttrs || ''} ${spec.lit[0]} data-n="`, `"></${spec.tag}>`];
        s.raw = s;
        class H extends Component {
            constructor(p) { super(p); this.state = { n: 0 }; }
            template() { return html(s, this.state.n); }
        }
        defineComponent(tag, H);
        const h = document.createElement(tag);
        document.body.appendChild(h);
        const el = h.querySelector(spec.tag);
        Object.assign(el, spec.base);
        await frame();
        const start = same(spec, spec.show(el), spec.lit[1]);
        await user(el);
        h.state.n++;
        await frame();
        record('lit', start && same(spec, spec.show(el), spec.U), [start, spec.show(el)]);
        h.remove();
    } else out.lit = 'n/a';

    // reset
    {
        const el = await mountWith(spec.tag, { ...spec.base, [spec.prop]: copy(spec.A) });
        // reset(name) since review r4; resetControllable(name) on round 2-3 trees
        const resetName = typeof el.reset === 'function' ? 'reset' : 'resetControllable';
        if (typeof el[resetName] !== 'function') out.reset = 'n/a';
        else {
            await user(el);
            try {
                el[resetName](spec.prop);
                await frame();
                record('reset', same(spec, spec.show(el), spec.A), spec.show(el));
            } catch (e) { out.reset = `threw ${e.message}`; }
        }
        el.remove();
    }
    return out;
}

describe('C1 harness: plain mirrors', function(it) {
    for (const spec of SPECS) {
        it(`${spec.tag} ${spec.prop}`, async () => {
            const out = await runSpec(spec);
            console.log(`DBG ${spec.tag} ${JSON.stringify(out)}`);
            const bad = Object.entries(out).filter(([, v]) => v !== 'ok' && v !== 'n/a');
            assert.deepEqual(bad, [], 'every check');
        });
    }
});
