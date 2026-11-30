/**
 * cl-* keep their state across a reconnect (plan 2026-11-29-v1x-path, C3).
 * State is seeded once (constructor); mounted() runs again after every move and
 * must not re-seed it from props. The move here is the fallback path (plain
 * remove + append), which every browser without moveBefore takes.
 */

import { describe, assert } from './test-runner.js';
import '../../ui/data/datatable.js';
import '../../ui/data/tree.js';
import '../../ui/panel/accordion.js';
import '../../ui/panel/fieldset.js';
import '../../ui/panel/splitter.js';
import '../../ui/panel/stepper.js';
import '../../ui/panel/tabview.js';
import '../../ui/form/input-text.js';
import '../../ui/form/input-password.js';
import '../../ui/form/input-search.js';
import '../../ui/form/input-mask.js';
import '../../ui/form/slider.js';
import '../../ui/form/rating.js';
import '../../ui/selection/chips.js';
import '../../ui/selection/segmented.js';
import '../../ui/misc/colorpicker.js';
import '../../ui/form/inplace.js';
import '../../ui/selection/autocomplete.js';
import '../../ui/form/calendar.js';
import '../../ui/form/otp.js';
import '../../ui/misc/code-block.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const json = v => JSON.stringify(v && typeof v.has === 'function' && typeof v.values === 'function' ? [...v.values()] : v);

async function mountWith(tag, props) {
    const el = document.createElement(tag);
    Object.assign(el, props);
    document.body.appendChild(el);
    await frame();
    return el;
}
async function move(el) {
    const parent = el.parentNode;
    el.remove();
    parent.appendChild(el);
    await frame();
}

// [tag, props, state key, the value a user interaction leaves there]
const CASES = [
    ['cl-datatable', { value: [{ a: 1, b: 2 }], sortfield: 'a', sortorder: 1 }, 'sortBy', 'b'],
    ['cl-tree', { value: [{ key: 'x', label: 'x' }, { key: 'y', label: 'y' }], selection: 'y' }, 'selectedKeys', new Set(['x'])],
    ['cl-accordion', { activeindex: 0 }, 'activeTabs', new Set([2])],
    ['cl-fieldset', { legend: 'L', toggleable: true, collapsed: false }, 'isCollapsed', true],
    ['cl-splitter', { panelsizes: [50, 50] }, 'sizes', [30, 70]],
    ['cl-stepper', { activeIndex: 0 }, 'currentStep', 2],
    ['cl-tabview', { activeindex: 0 }, 'activeTab', 1],
    ['cl-input-text', { value: '' }, 'internalValue', 'typed'],
    ['cl-input-password', { value: '' }, 'internalValue', 'typed'],
    ['cl-input-search', { value: '' }, 'internalValue', 'typed'],
    ['cl-input-mask', { mask: '999' }, 'buffer', ['1', '2', '']],
    ['cl-slider', { value: 10 }, 'internalValue', 30],
    ['cl-rating', { value: 1 }, 'internalValue', 3],
    ['cl-chips', { value: [] }, 'internalValue', ['a']],
    ['cl-segmented', { options: ['a', 'b'], value: 'a' }, 'internalValue', 'b'],
    ['cl-colorpicker', { value: '#000000' }, 'internalValue', '#ff0000'],
    ['cl-inplace', { value: '' }, 'internalValue', 'typed'],
    ['cl-autocomplete', { value: '' }, 'inputValue', 'typed'],
    ['cl-calendar', {}, 'yearRangeStart', 1992],
];

describe('C3: cl-* keep state across a move', function(it) {
    for (const [tag, props, key, value] of CASES) {
        it(`${tag}: ${key} survives a move`, async () => {
            const el = await mountWith(tag, props);
            el.state[key] = value;
            await frame();
            await move(el);
            const got = json(el.state[key]);
            el.remove();
            assert.equal(got, json(value), `${tag}.state.${key} after a move`);
        });
    }

    it('cl-otp: autofocus does not steal focus after a move', async () => {
        const other = document.createElement('input');
        document.body.appendChild(other);
        const el = await mountWith('cl-otp', { length: 4, autofocus: true });
        other.focus();
        await move(el);
        const kept = document.activeElement === other;
        el.remove(); other.remove();
        assert.ok(kept, 'focus stays on the field the user is in');
    });

    it('cl-code-block: src is fetched once, not once per move', async () => {
        const realFetch = window.fetch;
        let calls = 0;
        window.fetch = (...a) => { calls++; return Promise.resolve(new Response('x = 1\n')); };
        try {
            const el = await mountWith('cl-code-block', { src: '/nothing.js' });
            await frame();
            await move(el);
            await move(el);
            await frame();
            const text = el.querySelector('code, pre')?.textContent || '';
            el.remove();
            assert.deepEqual([calls, text.includes('x = 1')], [1, true], 'one fetch, code still shown');
        } finally { window.fetch = realFetch; }
    });
});

// The seeding props still apply when they change: set right after connect (before
// mounted()), or while detached - main re-seeded on every connect and got both.
// [tag, base props, prop, new value, state key, expected state]
const PROP_CASES = [
 ['cl-datatable', { value: [{a:1,b:2}] }, 'sortfield', 'b', 'sortBy', 'b'],
 ['cl-tree', { value: [{key:'x',label:'x'}] }, 'selection', 'x', 'selectedKeys', ['x']],
 ['cl-accordion', {}, 'activeindex', 2, 'activeTabs', [2]],
 ['cl-fieldset', { toggleable: true }, 'collapsed', true, 'isCollapsed', true],
 ['cl-splitter', {}, 'panelsizes', [30,70], 'sizes', [30,70]],
 ['cl-stepper', {}, 'activeIndex', 2, 'currentStep', 2],
 ['cl-tabview', {}, 'activeindex', 1, 'activeTab', 1],
 ['cl-input-text', {}, 'value', 'v', 'internalValue', 'v'],
 ['cl-input-password', {}, 'value', 'v', 'internalValue', 'v'],
 ['cl-input-search', {}, 'value', 'v', 'internalValue', 'v'],
 ['cl-input-mask', { mask: '999' }, 'value', '12', 'buffer', ['1','2','']],
 ['cl-slider', {}, 'value', 30, 'internalValue', 30],
 ['cl-rating', {}, 'value', 3, 'internalValue', 3],
 ['cl-chips', {}, 'value', ['a'], 'internalValue', ['a']],
 ['cl-segmented', { options: ['a','b'] }, 'value', 'b', 'internalValue', 'b'],
 ['cl-colorpicker', {}, 'value', '#ff0000', 'internalValue', '#ff0000'],
 ['cl-inplace', {}, 'value', 'v', 'internalValue', 'v'],
 ['cl-autocomplete', {}, 'value', 'v', 'inputValue', 'v'],
];
describe('C3: props still reach state across connects', function(it) {
  for (const [tag, base, prop, v, key, want] of PROP_CASES) {
    it(`${tag} (a) ${prop} set right after connect`, async () => {
      const el = document.createElement(tag); Object.assign(el, base); document.body.appendChild(el); el[prop] = v; await frame();
      const got = json(el.state[key]); el.remove(); assert.equal(got, json(want), got);
    });
    it(`${tag} (b) ${prop} changed while detached`, async () => {
      const el = document.createElement(tag); Object.assign(el, base); document.body.appendChild(el); await frame();
      el.remove(); el[prop] = v; document.body.appendChild(el); await frame();
      const got = json(el.state[key]); el.remove(); assert.equal(got, json(want), got);
    });
  }
});

describe('C3: a prop change then a user change survive a move (review r1, B1)', function(it) {
  it('cl-tabview: activeindex set to 1, user selects tab 2, move -> tab 2', async () => {
    const el = await mountWith('cl-tabview', { activeindex: 0, tabs: [{ header: 'a' }, { header: 'b' }, { header: 'c' }] });
    el.activeindex = '1'; await frame();
    const afterProp = el.state.activeTab;
    el.selectTab(2); await frame();
    await move(el);
    const got = [afterProp, el.state.activeTab]; el.remove();
    assert.deepEqual(got, [1, 2], 'activeTab after the prop change, after the move');
  });
});
