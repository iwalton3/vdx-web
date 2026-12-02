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

// A key `ctl:x` is the component's linked() field x (review r4; round 2's controllable);
// `ctlset:x` reads it as the one-element set the row was written against;
// `field:sel` is the text a field shows (review r3, C3: the draft is internal)
const readKey = (el, key) => key.startsWith('ctlset:') ? new Set([el.state[key.slice(7)]])
    : key.startsWith('ctl:') ? el.state[key.slice(4)]
    : key.startsWith('field:') ? el.querySelector(key.slice(6)).value : el.state[key];
const writeKey = (el, key, v) => {
    if (key.startsWith('ctlset:')) el.state[key.slice(7)] = [...v][0];
    else if (key.startsWith('ctl:')) el.state[key.slice(4)] = v;
    else el.state[key] = v;
};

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
    ['cl-datatable', { value: [{ a: 1, b: 2 }], sortfield: 'a', sortorder: 1 }, 'ctl:sortfield', 'b'],
    ['cl-tree', { value: [{ key: 'x', label: 'x' }, { key: 'y', label: 'y' }], selection: 'y' }, 'ctlset:selection', new Set(['x'])],
    ['cl-accordion', { activeindex: 0 }, 'ctlset:activeindex', new Set([2])],
    ['cl-fieldset', { legend: 'L', toggleable: true, collapsed: false }, 'ctl:collapsed', true],
    ['cl-splitter', { panelsizes: [50, 50] }, 'sizes', [30, 70]],
    ['cl-stepper', { activeIndex: 0 }, 'ctl:activeIndex', 2],
    ['cl-tabview', { activeindex: 0 }, 'ctl:activeindex', 1],
    ['cl-input-text', { value: '' }, 'ctl:value', 'typed'],
    ['cl-input-password', { value: '' }, 'ctl:value', 'typed'],
    ['cl-input-search', { value: '' }, 'ctl:value', 'typed'],
    ['cl-input-mask', { mask: '999' }, 'buffer', ['1', '2', '']],
    ['cl-slider', { value: 10 }, 'ctl:value', 30],
    ['cl-rating', { value: 1 }, 'ctl:value', 3],
    ['cl-chips', { value: [] }, 'ctl:value', ['a']],
    ['cl-segmented', { options: ['a', 'b'], value: 'a' }, 'ctl:value', 'b'],
    ['cl-colorpicker', { value: '#000000' }, 'ctl:value', '#ff0000'],
    ['cl-inplace', { value: '' }, 'ctl:value', 'typed'],
    ['cl-autocomplete', { value: '' }, 'inputValue', 'typed'],
    ['cl-calendar', {}, 'yearRangeStart', 1992],
];

describe('C3: cl-* keep state across a move', function(it) {
    for (const [tag, props, key, value] of CASES) {
        it(`${tag}: ${key} survives a move`, async () => {
            const el = await mountWith(tag, props);
            writeKey(el, key, value);
            await frame();
            await move(el);
            const got = json(readKey(el, key));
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
 ['cl-datatable', { value: [{a:1,b:2}] }, 'sortfield', 'b', 'ctl:sortfield', 'b'],
 ['cl-tree', { value: [{key:'x',label:'x'}] }, 'selection', 'x', 'ctlset:selection', ['x']],
 ['cl-accordion', {}, 'activeindex', 2, 'ctlset:activeindex', [2]],
 ['cl-fieldset', { toggleable: true }, 'collapsed', true, 'ctl:collapsed', true],
 // set once (owner SPLITTER, R-PANEL): a change after the first render is not applied
 ['cl-splitter', {}, 'panelsizes', [30,70], 'sizes', [50,50]],
 ['cl-stepper', {}, 'activeIndex', 2, 'ctl:activeIndex', 2],
 ['cl-tabview', {}, 'activeindex', 1, 'ctl:activeindex', 1],
 ['cl-input-text', {}, 'value', 'v', 'ctl:value', 'v'],
 ['cl-input-password', {}, 'value', 'v', 'ctl:value', 'v'],
 ['cl-input-search', {}, 'value', 'v', 'ctl:value', 'v'],
 ['cl-input-mask', { mask: '999' }, 'value', '12', 'buffer', ['1','2','']],
 ['cl-slider', {}, 'value', 30, 'ctl:value', 30],
 ['cl-rating', {}, 'value', 3, 'ctl:value', 3],
 ['cl-chips', {}, 'value', ['a'], 'ctl:value', ['a']],
 ['cl-segmented', { options: ['a','b'] }, 'value', 'b', 'ctl:value', 'b'],
 ['cl-colorpicker', {}, 'value', '#ff0000', 'ctl:value', '#ff0000'],
 ['cl-inplace', {}, 'value', 'v', 'ctl:value', 'v'],
 ['cl-autocomplete', {}, 'value', 'v', 'field:input', 'v'],
];
describe('C3: props still reach state across connects', function(it) {
  for (const [tag, base, prop, v, key, want] of PROP_CASES) {
    it(`${tag} (a) ${prop} set right after connect`, async () => {
      const el = document.createElement(tag); Object.assign(el, base); document.body.appendChild(el); el[prop] = v; await frame();
      const got = json(readKey(el, key)); el.remove(); assert.equal(got, json(want), got);
    });
    it(`${tag} (b) ${prop} changed while detached`, async () => {
      const el = document.createElement(tag); Object.assign(el, base); document.body.appendChild(el); await frame();
      el.remove(); el[prop] = v; document.body.appendChild(el); await frame();
      const got = json(readKey(el, key)); el.remove(); assert.equal(got, json(want), got);
    });
  }
});

describe('C3: a prop change then a user change survive a move (review r1, B1)', function(it) {
  it('cl-tabview: activeindex set to 1, user selects tab 2, move -> tab 2', async () => {
    const el = await mountWith('cl-tabview', { activeindex: 0, tabs: [{ header: 'a' }, { header: 'b' }, { header: 'c' }] });
    el.activeindex = '1'; await frame();
    const afterProp = el.state.activeindex;
    el.selectTab(2); await frame();
    await move(el);
    const got = [afterProp, el.state.activeindex]; el.remove();
    assert.deepEqual(got, [1, 2], 'activeTab after the prop change, after the move');
  });
});

// Review r2, F3 (owner RECON): no delivery of prop changes at reconnect.
describe('F3: changes made while detached are not delivered at reconnect', function(it) {
    it('cl-dialog closed while detached does not move focus at reconnect (C4b, probe3 V5)', async () => {
        await import('../../ui/overlay/dialog.js');
        const opener = document.createElement('button');
        const other = document.createElement('input');
        document.body.append(opener, other);
        opener.focus();
        const d = await mountWith('cl-dialog', { header: 'h' });
        d.visible = true;               // opened while connected: remembers the opener
        await frame();
        d.remove();
        d.visible = false;              // the page closes it while it is detached
        other.focus();                  // the user moves on
        document.body.appendChild(d);
        await frame();
        const kept = document.activeElement === other;
        d.remove(); opener.remove(); other.remove();
        assert.ok(kept, 'focus stays where the user put it');
    });
});
