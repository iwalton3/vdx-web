/**
 * cl-* controllables (triage/2026-11-30-v1x-path-review-r2/plan.md, C1): per
 * component, (1) round trip - the user changes it, the page writes the value
 * back, the display is unchanged; (2) a changed prop replaces the user's value,
 * an equal re-pass keeps it; (3) a move keeps it; (4) resetControllable
 * re-adopts the prop.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component, flushSync } from '../../lib/framework.js';
import '../../ui/panel/tabview.js';
import '../../ui/form/toggle.js';
import '../../ui/form/calendar.js';
import '../../ui/form/input-mask.js';
import '../../ui/panel/accordion.js';
import '../../ui/form/inplace.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
let seq = 0;

/** Mount a host whose template is `tpl(host)`; state starts as `state`. */
async function mountHost(state, tpl) {
    const tag = `ctl-host-${++seq}`;
    class Host extends Component {
        constructor(props) { super(props); this.state = { ...state }; }
        template() { return tpl(this); }
    }
    defineComponent(tag, Host);
    const el = document.createElement(tag);
    document.body.appendChild(el);
    await frame();
    return el;
}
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

describe('C1: cl-tabview activeindex', function(it) {
    const TABS = [{ header: 'A', content: 'a' }, { header: 'B', content: 'b' }, { header: 'C', content: 'c' }];
    const active = el => [...el.querySelectorAll('.tab-header')].findIndex(h => h.classList.contains('active'));
    const click = async (el, i) => { el.querySelectorAll('.tab-header')[i].click(); await frame(); };

    it('round trip through on-change keeps the pick', async () => {
        const h = await mountHost({ v: 0 }, host => html`
            <cl-tabview tabs="${TABS}" activeindex="${host.state.v}"
                on-change="${(e, v) => { host.state.v = v; }}"></cl-tabview>`);
        const t = h.querySelector('cl-tabview');
        await click(t, 2);
        assert.equal(h.state.v, 2, 'page got the pick');
        assert.equal(active(t), 2, 'display unchanged after write-back');
        h.remove();
    });

    it('literal activeindex="1": a number in the field, the pick survives a page re-render', async () => {
        const h = await mountHost({ n: 0 }, host => html`
            <cl-tabview tabs="${TABS}" activeindex="1" data-n="${host.state.n}"></cl-tabview>`);
        const t = h.querySelector('cl-tabview');
        assert.equal(t.state.activeindex, 1, 'the linked field parses it: a number');
        assert.equal(active(t), 1, 'starts on the literal');
        await click(t, 2);
        flushSync(() => { h.state.n++; });
        await frame();
        assert.equal(active(t), 2, 'unchanged literal keeps the pick');
        h.remove();
    });

    it('a changed prop replaces the pick; an equal re-pass keeps it; a move keeps it; reset re-adopts', async () => {
        const t = await mountWith('cl-tabview', { tabs: TABS, activeindex: 0 });
        await click(t, 2);
        t.activeindex = 0;
        await frame();
        assert.equal(active(t), 2, 'equal re-pass keeps the pick');
        t.tabs = [...TABS];
        await frame();
        assert.equal(active(t), 2, 'a tabs change keeps the pick');
        await move(t);
        assert.equal(active(t), 2, 'a move keeps the pick');
        t.reset('activeindex');
        await frame();
        assert.equal(active(t), 0, 'reset re-adopts the prop');
        await click(t, 2);
        t.activeindex = 1;
        await frame();
        assert.equal(active(t), 1, 'a changed prop replaces the pick');
        t.remove();
    });
});

describe('C1: cl-toggle checked + value', function(it) {
    const on = el => el.querySelector('.toggle-track').classList.contains('checked');
    const click = async el => { el.querySelector('.cl-toggle-wrapper').click(); await frame(); };

    it('round trip through x-model and through checked + on-change', async () => {
        const h = await mountHost({ a: false, b: false }, host => html`
            <cl-toggle id="a" x-model="a"></cl-toggle>
            <cl-toggle id="b" checked="${host.state.b}" on-change="${(e, v) => { host.state.b = v; }}"></cl-toggle>`);
        const a = h.querySelector('#a'), b = h.querySelector('#b');
        await click(a);
        await click(b);
        assert.equal(h.state.a, true, 'x-model got true');
        assert.equal(h.state.b, true, 'on-change got true');
        assert.ok(on(a) && on(b), 'both still on after the write-back');
        await click(a);
        assert.equal(h.state.a, false, 'x-model got false');
        assert.ok(!on(a), 'and shows off');
        h.remove();
    });

    it('a move keeps the user value; equal re-pass keeps it; a changed prop replaces it; reset re-adopts', async () => {
        const t = await mountWith('cl-toggle', { checked: false });
        await click(t);
        await move(t);
        assert.ok(on(t), 'a move keeps the user value');
        t.checked = false;
        await frame();
        assert.ok(on(t), 'equal re-pass keeps it');
        t.reset('checked');
        await frame();
        assert.ok(!on(t), 'reset re-adopts checked=false');
        await click(t);
        t.checked = true;
        t.checked = false;
        await frame();
        assert.ok(!on(t), 'a changed prop replaces it');
        t.remove();
    });

    it('x-model drives value: the user write lands on value, not checked', async () => {
        const t = await mountWith('cl-toggle', { value: false });
        await click(t);
        assert.ok(on(t), 'on');
        t.value = true;    // page writes back what the user did
        await frame();
        assert.ok(on(t), 'still on');
        t.value = false;   // page changes it
        await frame();
        assert.ok(!on(t), 'page value wins');
        t.remove();
    });
});

describe('C1: cl-calendar value', function(it) {
    const header = el => el.querySelector('.calendar-header .month-year-btn').textContent.trim();
    const dayCell = (el, n) => [...el.querySelectorAll('.calendar-grid .day:not(.empty)')]
        .find(d => d.textContent.trim() === String(n));
    const click = async (el, n) => { dayCell(el, n).click(); await frame(); };
    const next = async el => { el.querySelector('.nav-btn[title="Next month"]').click(); await frame(); };

    it('single: round trip keeps the selected day and the view', async () => {
        const h = await mountHost({ d: '2026-03-10' }, host => html`
            <cl-calendar inline value="${host.state.d}"
                on-change="${(e, v) => { host.state.d = v; }}"></cl-calendar>`);
        const c = h.querySelector('cl-calendar');
        await click(c, 20);
        assert.equal(h.state.d, '2026-03-20', 'page got the pick');
        assert.ok(dayCell(c, 20).classList.contains('selected'), 'day 20 selected after write-back');
        assert.equal(header(c), 'March', 'view stays');
        h.remove();
    });

    it('range: a write-back of the picked range keeps the month the user ended on', async () => {
        const h = await mountHost({ r: { start: '2026-03-01', end: '2026-03-02' } }, host => html`
            <cl-calendar inline selection-mode="range" value="${host.state.r}"
                on-change="${(e, v) => { host.state.r = v; }}"></cl-calendar>`);
        const c = h.querySelector('cl-calendar');
        await click(c, 12);           // first click: a fresh range starts
        await next(c);
        await click(c, 5);            // second click in April: end
        assert.deepEqual(h.state.r, { start: '2026-03-12', end: '2026-04-05' }, 'page got the range');
        assert.equal(header(c), 'April', 'view stays on the month the user ended on');
        assert.ok(dayCell(c, 5).classList.contains('range-end'), 'end shown');
        h.remove();
    });

    it('a changed prop replaces the pick and moves the view; equal re-pass keeps; move keeps; reset re-adopts', async () => {
        const c = await mountWith('cl-calendar', { inline: true, value: '2026-03-10' });
        await click(c, 20);
        c.value = '2026-03-10';      // equal re-pass
        await frame();
        assert.ok(dayCell(c, 20).classList.contains('selected'), 'equal re-pass keeps the pick');
        await move(c);
        assert.ok(dayCell(c, 20).classList.contains('selected'), 'a move keeps the pick');
        c.reset('value');
        await frame();
        assert.ok(dayCell(c, 10).classList.contains('selected'), 'reset re-adopts the prop');
        await click(c, 20);
        await next(c);
        c.value = '2026-07-04';
        await frame();
        assert.equal(header(c), 'July', 'a changed prop moves the view');
        assert.ok(dayCell(c, 4).classList.contains('selected'), 'and selects its day');
        c.remove();
    });

    // gate-f0.md: expected values are fe2c107's, measured on that tree
    it('a clear keeps the month the user navigated to (user Clear, page sets empty)', async () => {
        for (const how of ['user', 'page']) {
            const c = await mountWith('cl-calendar', { inline: true, value: '2026-03-10' });
            await next(c);
            if (how === 'user') c.querySelector('.clear-btn').click();
            else c.value = '';
            await frame();
            const got = header(c);
            c.remove();
            assert.equal(got, 'April', `${how} clear keeps April`);
        }
    });

    it('A -> B -> A: the view and the text follow each change, nothing stale comes back', async () => {
        const c = await mountWith('cl-calendar', { inline: true, value: '2026-03-10' });
        await next(c);
        c.value = '2026-07-04'; await frame();
        c.value = '2026-03-10'; await frame();
        assert.equal(header(c), 'March', 'A again shows A\'s month, not the old navigation');
        c.remove();
        const d = await mountWith('cl-calendar', { value: '2026-03-10' });
        d.querySelector('cl-input-mask').dispatchEvent(new CustomEvent('input', { detail: { value: '03/1' } }));
        await frame();
        d.value = '2026-07-04'; await frame();
        d.value = '2026-03-10'; await frame();
        const text = d.querySelector('cl-input-mask input').value;
        d.remove();
        assert.equal(text, '03/10/2026', 'typed text does not come back');
    });

    it('dateFormat change re-formats the shown value (DATEFMT)', async () => {
        const c = await mountWith('cl-calendar', { value: '2026-03-10' });
        const input = () => c.querySelector('cl-input-mask input');
        assert.equal(input().value, '03/10/2026', 'default format');
        c.dateFormat = 'DD/MM/YYYY';
        await frame();
        assert.equal(input().value, '10/03/2026', 'follows the new format');
        c.remove();
    });
});

describe('C1/C2: cl-accordion', function(it) {
    const TABS = [{ header: 'a', content: 'a' }, { header: 'b', content: 'b' }, { header: 'c', content: 'c' }];
    const open = el => [...el.querySelectorAll('.accordion-tab')].map((t, i) => t.classList.contains('active') ? i : -1).filter(i => i >= 0);
    const click = async (el, i) => { el.querySelectorAll('.accordion-header')[i].click(); await frame(); };

    it('closing the open tab reports null, and a write-back of null keeps it closed (R-NULL)', async () => {
        const h = await mountHost({ v: 0 }, host => html`
            <cl-accordion tabs="${TABS}" activeindex="${host.state.v}"
                on-change="${(e, v) => { host.state.v = v; }}"></cl-accordion>`);
        const a = h.querySelector('cl-accordion');
        await click(a, 0);
        await frame();
        const got = [h.state.v, open(a)];
        h.remove();
        assert.deepEqual(got, [null, []], 'detail.value null, nothing open after the write-back');
    });

    it('a multiple change after mount leaves the open tabs alone until the next click (as 1.2; review r5, D8)', async () => {
        const a = await mountWith('cl-accordion', { tabs: TABS, multiple: true });
        await click(a, 0);
        await click(a, 2);
        a.multiple = false;
        await frame();
        const got = open(a);
        a.remove();
        assert.deepEqual(got, [0, 2], 'the user\'s open tabs');
    });
});

describe('C3: cl-input-mask mask keeps its 1.2 change path (L-MASK)', function(it) {
    it('a mask change after mount re-parses the value into a fresh buffer', async () => {
        // Re-parsing differs from re-using the buffer here ('123456'): the '-'
        // takes a position under a mask with no literal
        const m = await mountWith('cl-input-mask', { mask: '999-999', value: '123-456' });
        m.mask = '999999';
        await frame();
        const got = m.querySelector('input').value;
        m.remove();
        assert.equal(got, '12345', 're-parsed under the new mask (fe2c107 and HEAD alike)');
    });
});

describe('C1: cl-inplace has no editing guard', function(it) {
    it('a page change while editing is the value once the editor closes', async () => {
        const el = await mountWith('cl-inplace', { value: 'a' });
        el.querySelector('.cl-inplace.display').click();
        await frame();
        el.value = 'b';
        await frame();
        const draft = el.querySelector('.inplace-input').value;
        el.querySelector('.inplace-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await frame();
        const got = [draft, el.querySelector('.cl-inplace').textContent.trim()];
        el.remove();
        assert.deepEqual(got, ['a', 'b'], 'the draft stays while editing; cancel shows the page value');
    });
});

describe('C1: cl-code-runner Reset', function(it) {
    it('Reset (reset()) shows the page files again and keeps working after', async () => {
        await import('../../ui/misc/code-runner.js');
        const el = await mountWith('cl-code-runner', { files: { 'index.html': '<p>a</p>' } });
        const ta = () => el.querySelector('textarea');
        ta().value = 'typed';
        ta().dispatchEvent(new Event('input', { bubbles: true }));
        await frame();
        [...el.querySelectorAll('cl-button')].find(b => b.getAttribute('label') === 'Reset').click();
        await frame();
        const afterReset = ta().value;
        el.files = { 'index.html': '<p>b</p>' };
        await frame();
        const got = [afterReset, ta().value];
        el.remove();
        assert.deepEqual(got, ['<p>a</p>', '<p>b</p>'], 'original after Reset, then the page\'s new files');
    });
});

describe('C1: cl-virtual-list deprecated selectedIndex', function(it) {
    it('converts to the key and writes the pick; -1 is ignored', async () => {
        await import('../../ui/data/virtual-list.js');
        const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
        const el = await mountWith('cl-virtual-list', { items, keyFn: i => i.id, selectable: true, height: '300px', selectedIndex: 1 });
        const sel = () => el.querySelector('.virtual-list-item.selected')?.dataset.key ?? null;
        const start = sel();
        el.selectedIndex = 2;
        await frame();
        const moved = sel();
        el.selectedIndex = -1;
        await frame();
        const got = [start, moved, sel()];
        el.remove();
        assert.deepEqual(got, ['b', 'c', 'c'], 'index 1 -> b, 2 -> c, -1 keeps c');
    });
});

describe('C1/C4/C3: cl-autocomplete', function(it) {
    const SUG = [{ value: 'v1', label: 'Apple' }, { value: 'v2', label: 'Banana' }];
    const wait = (ms = 40) => new Promise(r => setTimeout(r, ms));
    const field = ac => ac.querySelector('input').value;
    const type = async (ac, text) => { const i = ac.querySelector('input'); i.value = text; i.dispatchEvent(new Event('input', { bubbles: true })); await wait(); await frame(); };

    it('AUTO: a pick shows its label through the write-back; a page value shows its label, else itself', async () => {
        await import('../../ui/selection/autocomplete.js');
        const h = await mountHost({ v: '' }, host => html`
            <cl-autocomplete delay="${0}" suggestions="${SUG}" value="${host.state.v}"
                on-change="${(e, v) => { host.state.v = v; }}"></cl-autocomplete>`);
        const ac = h.querySelector('cl-autocomplete');
        await type(ac, 'App');
        [...ac.querySelectorAll('.suggestion')].find(s => s.textContent.includes('Apple')).click();
        await frame(); await frame();
        const picked = [h.state.v, field(ac)];
        h.state.v = 'v2'; await frame(); await frame();
        const other = field(ac);
        h.state.v = 'v9'; await frame(); await frame();
        const got = [...picked, other, field(ac)];
        h.remove();
        assert.deepEqual(got, ['v1', 'Apple', 'Banana', 'v9'], '[state, field after pick+write-back, page v2, page v9]');
    });

    it('typed abc, the page clears, the page restores abc (round 1 probe1 T4)', async () => {
        await import('../../ui/selection/autocomplete.js');
        const h = await mountHost({ q: '' }, () => html`<cl-autocomplete delay="${0}" suggestions="${['abc', 'abd']}" x-model="q"></cl-autocomplete>`);
        const ac = h.querySelector('cl-autocomplete');
        await type(ac, 'abc');
        const typed = [field(ac), h.state.q];
        h.state.q = ''; await frame(); await frame();
        const cleared = field(ac);
        h.state.q = 'abc'; await frame(); await frame();
        const got = [...typed, cleared, field(ac)];
        h.remove();
        assert.deepEqual(got, ['abc', 'abc', '', 'abc'], '[typed field, state, after clear, after restore]');
    });

    it('new suggestions show at once in an open list (V-CACHE)', async () => {
        await import('../../ui/selection/autocomplete.js');
        const ac = await mountWith('cl-autocomplete', { delay: 0, suggestions: ['abc', 'abd'] });
        await type(ac, 'ab');
        ac.suggestions = ['abc', 'abd', 'abe'];
        await frame(); await frame();
        const got = [...ac.querySelectorAll('.suggestion')].map(s => s.textContent.trim());
        ac.remove();
        assert.deepEqual(got, ['abc', 'abd', 'abe'], 'the open list after the suggestions change');
    });
});

describe('C2: set once - a change after mount leaves the user\'s state alone', function(it) {
    it('cl-splitter panelsizes (owner SPLITTER, R-PANEL)', async () => {
        await import('../../ui/panel/splitter.js');
        const el = await mountWith('cl-splitter', { panelsizes: [50, 50] });
        el.state.sizes = [30, 70];          // where the user dragged it
        el.panelsizes = [60, 40];
        await frame();
        const got = [...el.state.sizes];
        el.remove();
        assert.deepEqual(got, [30, 70], 'the user\'s layout');
    });

    it('cl-calendar and cl-colorpicker inline (L-MODE)', async () => {
        await import('../../ui/misc/colorpicker.js');
        const cal = await mountWith('cl-calendar', {});
        const cp = await mountWith('cl-colorpicker', {});
        cal.inline = true;
        cp.inline = true;
        await frame();
        const got = [!!cal.querySelector('.calendar-picker'), !!cp.querySelector('.color-picker')];
        cal.remove(); cp.remove();
        assert.deepEqual(got, [false, false], 'no picker opened by a mode change');
    });
});

describe('C6: cl-* flags read through boolProp (propmap left in review r4)', function(it) {
    it('literal "false" is false and bare is true; props and el.x keep the value written', async () => {
        await import('../../ui/button/button.js');
        await import('../../ui/overlay/dialog.js');
        const box = document.createElement('div');
        box.innerHTML = '<cl-button id="f" disabled="false"></cl-button><cl-button id="b" disabled></cl-button>' +
            '<cl-dialog id="d" closable="false"></cl-dialog>';
        document.body.appendChild(box);
        await frame();
        const f = box.querySelector('#f'), b = box.querySelector('#b'), d = box.querySelector('#d');
        const got = [f.props.disabled, f.disabled, b.props.disabled, d.props.closable,
            f.querySelector('button').disabled, b.querySelector('button').disabled];
        box.remove();
        assert.deepEqual(got, ['false', 'false', '', 'false', false, true],
            '[f props, f el, bare props, default-true flag props, f inner button disabled, bare inner disabled]');
    });

    it('a template literal flag too', async () => {
        await import('../../ui/button/button.js');
        const h = await mountHost({}, () => html`<cl-button disabled="false"></cl-button>`);
        const btn = h.querySelector('cl-button');
        const got = [btn.props.disabled, btn.querySelector('button').disabled];
        h.remove();
        assert.deepEqual(got, ['false', false], 'literal disabled="false" in a template');
    });
});

describe('D3: the site\'s cl-code-runner shape', function(it) {
    it('files from a method (a new object each render, no write-back): an edit survives a page re-render', async () => {
        await import('../../ui/misc/code-runner.js');
        const h = await mountHost({ n: 0 }, host => html`
            <p>${host.state.n}</p>
            <cl-code-runner files="${(void host.state.n, { 'index.html': '<p>demo</p>' })}" previewLabel="Preview"></cl-code-runner>`);
        const ta = () => h.querySelector('cl-code-runner textarea');
        ta().value = 'edited';
        ta().dispatchEvent(new Event('input', { bubbles: true }));
        await frame();
        h.state.n++;
        await frame(); await frame();
        const got = ta().value;
        h.remove();
        assert.equal(got, 'edited', 'the user\'s edit');
    });
});

// Review round 3 (triage 2026-12-02-v1x-review-r3), settled fixes landed before planning
describe('r3: cl-inplace and cl-input-number', function(it) {
    const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

    it('cl-inplace: a page change while open, then Enter without typing - the page value stays, no change emitted (C29)', async () => {
        const el = await mountWith('cl-inplace', { value: 'a' });
        const emitted = [];
        el.addEventListener('change', e => emitted.push(e.detail && e.detail.value));
        el.querySelector('.cl-inplace').click(); await frame();
        el.value = 'b'; await frame();
        el.querySelector('.inplace-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await frame();
        const got = [el.querySelector('.cl-inplace').textContent.trim(), emitted];
        el.remove();
        assert.deepEqual(got, ['b', []], '[shown, change events]');
    });

    it('cl-input-number: a commit equal to a value emitted in an earlier editing session still reaches the page (C31)', async () => {
        await import('../../ui/form/input-number.js');
        const h = await mountHost({ n: 3 }, () => html`<cl-input-number x-model="n" min="${0}" max="${10}"></cl-input-number>`);
        const inp = h.querySelector('cl-input-number input');
        inp.value = '0'; fire(inp, 'input'); await frame();
        fire(inp, 'change'); await frame();
        const a = h.state.n;
        h.state.n = 8; await frame(); await frame();
        const shown = inp.value;
        inp.value = ''; fire(inp, 'input');
        fire(inp, 'change'); await frame();
        const got = [a, shown, h.state.n, inp.value];
        h.remove();
        assert.deepEqual(got, [0, '8', 0, '0'], '[after typing 0, field after page 8, state after clear+commit, field]');
    });

    it('cl-input-number: a commit that clamped does not suppress the same clamp in a later session (C31)', async () => {
        await import('../../ui/form/input-number.js');
        const h = await mountHost({ n: 3 }, () => html`<cl-input-number x-model="n" min="${0}" max="${10}"></cl-input-number>`);
        const inp = h.querySelector('cl-input-number input');
        inp.value = '15'; fire(inp, 'input'); fire(inp, 'change'); await frame();
        const a = h.state.n;
        h.state.n = 8; await frame(); await frame();
        inp.value = '15'; fire(inp, 'input'); fire(inp, 'change'); await frame();
        const got = [a, h.state.n, inp.value];
        h.remove();
        assert.deepEqual(got, [10, 10, '10'], '[first clamp, state after the second clamp, field]');
    });
});
