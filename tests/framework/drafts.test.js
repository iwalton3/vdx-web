// Review round 3 (triage 2026-12-02-v1x-review-r3, plan C1-C4): derived values are
// getters, a draft is re-seeded only when it no longer stands for its inputs
// (docs/components.md, "Derived values and drafts"). Rows from the round's spike probe,
// read through the DOM; each finding row was red at 2e35aa6.
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component } from '../../lib/framework.js';
import '../../ui/form/calendar.js';
import '../../ui/form/input-mask.js';
import '../../ui/form/input-number.js';
import '../../ui/selection/autocomplete.js';
import '../../ui/data/virtual-list.js';
import '../../ui/form/otp.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let seq = 0;
async function mountHost(state, tpl) {
    const tag = `drafts-host-${++seq}`;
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
const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
// Real keystrokes into a cl-input-mask's <input> (its keydown handler)
async function typeKeys(input, keys) {
    input.focus(); await frame();
    for (const k of keys) {
        const m = input.closest('cl-input-mask');
        const pos = m.bufferIdxToDisplayPos(m.getNextEmptyBufferIdx());
        input.setSelectionRange(pos, pos);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
        await frame();
    }
}
// The shown text, without slot chars and trailing literals
const text = input => input.value.replace(/_/g, '').replace(/[^0-9A-Za-z]+$/, '');
const reattach = async el => { el.remove(); document.body.appendChild(el); await frame(); await frame(); };

describe('Drafts and derived values: findings (round 3, C1-C4)', function(it) {
    it('D1 calendar range: re-picking the identical range shows the range (DOM)', async () => {
        const c = await mountWith('cl-calendar', { inline: true, selectionMode: 'range', value: { start: '2026-03-05', end: '2026-03-10' } });
        const day = n => [...c.querySelectorAll('.calendar-grid .day:not(.empty)')].find(d => d.textContent.trim() === String(n));
        day(5).click(); await frame();
        day(10).click(); await frame();
        const got = [c.querySelectorAll('.day.range-end').length, c.querySelectorAll('.day.in-range').length];
        // and a third click starts a new range (not "second click")
        day(20).click(); await frame();
        got.push(c.querySelectorAll('.day.range-end').length);
        c.remove();
        assert.deepEqual(got, [1, 4, 0], '[range-end cells, in-range cells, range-end after a 3rd click]');
    });
    it('D2 calendar single: Clear with value "" clears REAL typed partial text in the inner mask', async () => {
        const c = await mountWith('cl-calendar', { value: '' });
        const inp = c.querySelector('cl-input-mask input');
        await typeKeys(inp, ['0', '3', '1']);
        const before = text(inp);
        c.clearDate(); await frame(); await frame();
        const got = [before, text(inp)];
        c.remove();
        assert.deepEqual(got, ['03/1', ''], '[typed, after Clear]');
    });
    it('D5 input-mask required: emptied by keystrokes then blurred shows the error (DOM)', async () => {
        const m = await mountWith('cl-input-mask', { mask: '999', required: true, value: '123' });
        const inp = m.querySelector('input');
        inp.focus(); await frame();
        for (let i = 3; i > 0; i--) {
            inp.setSelectionRange(i, i);
            inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
            await frame();
        }
        inp.blur(); fire(inp, 'blur'); await frame();
        const got = m.querySelector('.error-text')?.textContent.trim() ?? null;
        m.remove();
        assert.equal(got, 'This field is required');
    });
    it('D5x input-mask required under x-model: emptied then blurred shows the error', async () => {
        const h = await mountHost({ v: '123' }, host => html`<cl-input-mask mask="999" required="${true}" x-model="v"></cl-input-mask>`);
        const inp = h.querySelector('cl-input-mask input');
        inp.focus(); await frame();
        for (let i = 3; i > 0; i--) {
            inp.setSelectionRange(i, i);
            inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
            await frame();
        }
        inp.blur(); fire(inp, 'blur'); await frame(); await frame();
        const got = [h.state.v, h.querySelector('.error-text')?.textContent.trim() ?? null];
        h.remove();
        assert.deepEqual(got, ['', 'This field is required']);
    });
    it('D10 calendar: dateFormat changed while detached re-formats at reattach (DOM)', async () => {
        const c = await mountWith('cl-calendar', { value: '2026-03-10' });
        c.remove(); c.dateFormat = 'DD/MM/YYYY';
        document.body.appendChild(c); await frame(); await frame();
        const got = c.querySelector('cl-input-mask input').value;
        c.remove();
        assert.equal(got, '10/03/2026');
    });
    it('D10s calendar: selectionMode changed while detached shows the range text at reattach', async () => {
        const c = await mountWith('cl-calendar', { value: '2026-03-05/2026-03-10' });
        c.remove(); c.selectionMode = 'range';
        document.body.appendChild(c); await frame(); await frame();
        const got = c.querySelector('.calendar-range-input')?.value ?? null;
        c.remove();
        assert.equal(got, '03/05/2026 – 03/10/2026');
    });
});

describe('Drafts and derived values: edges (round 3, C1-C4)', function(it) {
    // The characters the field shows: a focused mask also shows its placeholder
    // and literal characters (Chrome: "12_"), so compare what was typed
    const typed = (m) => m.querySelector('input').value.replace(/[^0-9a-zA-Z]/g, '');
    const halfMask = async () => {
        const m = await mountWith('cl-input-mask', { mask: '999', value: '' });
        await typeKeys(m.querySelector('input'), ['1', '2']);
        return m;
    };
    it('E1 mask half-typed survives detach/reattach with nothing changed', async () => {
        const m = await halfMask(); await reattach(m);
        const got = typed(m); m.remove();
        assert.equal(got, '12');
    });
    it('E2 mask half-typed survives an unrelated prop change', async () => {
        const m = await halfMask(); m.placeholder = 'x'; await frame();
        const got = typed(m); m.remove();
        assert.equal(got, '12');
    });
    it('E3 mask half-typed, mask changed (connected): buffer re-seeded to the new slot count', async () => {
        const m = await halfMask(); m.mask = '99-99'; await frame();
        const cleared = typed(m);
        await typeKeys(m.querySelector('input'), ['1', '2', '3', '4']);
        const got = [cleared, typed(m)]; m.remove();
        assert.deepEqual(got, ['', '1234'], 'cleared, then four slots fill (three would hold 123)');
    });
    it('E13 mask half-typed, page sets the value: the value shows', async () => {
        const m = await halfMask(); m.value = '456'; await frame();
        const got = typed(m); m.remove();
        assert.equal(got, '456');
    });
    const halfCal = async () => {
        const c = await mountWith('cl-calendar', { value: '' });
        await typeKeys(c.querySelector('cl-input-mask input'), ['0', '3', '1']);
        return c;
    };
    const calText = c => text(c.querySelector('cl-input-mask input'));
    it('E4 calendar half-typed survives detach/reattach', async () => {
        const c = await halfCal(); await reattach(c);
        const got = calText(c); c.remove();
        assert.equal(got, '03/1');
    });
    it('E5 calendar half-typed survives an unrelated prop change', async () => {
        const c = await halfCal(); c.label = 'When'; await frame(); await frame();
        const got = calText(c); c.remove();
        assert.equal(got, '03/1');
    });
    it('E6 calendar half-typed, dateFormat changed: re-seeded (text no longer stands)', async () => {
        const c = await halfCal(); c.dateFormat = 'DD/MM/YYYY'; await frame(); await frame();
        const got = calText(c); c.remove();
        assert.equal(got, '');
    });
    it('E12 calendar half-typed, page sets the value: the value shows', async () => {
        const c = await halfCal(); c.value = '2026-03-10'; await frame(); await frame();
        const got = calText(c); c.remove();
        assert.equal(got, '03/10/2026');
    });
    it('E7 autocomplete F42: suggestions arriving after the value show its label', async () => {
        const ac = await mountWith('cl-autocomplete', { value: 'v2', suggestions: [] });
        ac.suggestions = [{ value: 'v2', label: 'Banana' }]; await frame();
        const got = ac.querySelector('input').value; ac.remove();
        assert.equal(got, 'Banana');
    });
    it('E8 autocomplete: suggestions change mid-typing keeps the typed text', async () => {
        const ac = await mountWith('cl-autocomplete', { delay: 300, suggestions: [{ value: 'a', label: 'Apple' }] });
        const i = ac.querySelector('input'); i.value = 'ap'; fire(i, 'input'); await frame();
        ac.suggestions = [{ value: 'a', label: 'Apricot' }]; await frame();
        const got = ac.querySelector('input').value; ac.remove();
        assert.equal(got, 'ap');
    });
    const header = c => [...c.querySelectorAll('.month-year-btn')].slice(0, 2).map(b => b.textContent.trim()).join(' ');
    it('E14 calendar range: a page value in another month moves the view', async () => {
        const c = await mountWith('cl-calendar', { inline: true, selectionMode: 'range', value: { start: '2026-03-05', end: '2026-03-10' } });
        const a = header(c);
        c.value = { start: '2026-07-01', end: '2026-07-05' }; await frame();
        const got = [a, header(c)]; c.remove();
        assert.deepEqual(got, ['March 2026', 'July 2026']);
    });
    it('E14s calendar single: a page value in another month moves the view', async () => {
        const c = await mountWith('cl-calendar', { inline: true, value: '2026-03-05' });
        c.value = '2026-07-01'; await frame();
        const got = header(c); c.remove();
        assert.equal(got, 'July 2026');
    });
    const rday = (c, n) => [...c.querySelectorAll('.calendar-grid .day:not(.empty)')].find(d => d.textContent.trim() === String(n));
    it('E15a calendar range: a half-pick survives detach/reattach', async () => {
        const c = await mountWith('cl-calendar', { inline: true, selectionMode: 'range', value: { start: '2026-03-05', end: '2026-03-10' } });
        rday(c, 20).click(); await frame();
        await reattach(c);
        const got = [c.querySelectorAll('.day.range-start').length, c.querySelectorAll('.day.range-end').length];
        c.remove();
        assert.deepEqual(got, [1, 0], '[start cells, end cells] while half-picked');
    });
    it('E15b calendar range: identical re-pick, then a half-pick survives detach/reattach', async () => {
        const c = await mountWith('cl-calendar', { inline: true, selectionMode: 'range', value: { start: '2026-03-05', end: '2026-03-10' } });
        rday(c, 5).click(); await frame(); rday(c, 10).click(); await frame();
        rday(c, 20).click(); await frame();
        await reattach(c);
        const got = [c.querySelectorAll('.day.range-start').length, c.querySelectorAll('.day.range-end').length];
        c.remove();
        assert.deepEqual(got, [1, 0], '[start cells, end cells] while half-picked');
    });
    it('E16 autocomplete (DOM version of reconnect-state C3 rows): value set right after connect, and changed while detached', async () => {
        const a = document.createElement('cl-autocomplete'); document.body.appendChild(a); a.value = 'v'; await frame();
        const got = [a.querySelector('input').value];
        a.remove(); a.value = 'w'; document.body.appendChild(a); await frame(); await frame();
        got.push(a.querySelector('input').value); a.remove();
        assert.deepEqual(got, ['v', 'w']);
    });
    const vlItems = () => [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const vlSel = el => el.querySelector('.virtual-list-item.selected')?.dataset.key ?? null;
    it('E9 virtual-list: user clicks a row, then the page changes selectedIndex', async () => {
        const el = await mountWith('cl-virtual-list', { items: vlItems(), keyFn: i => i.id, selectable: true, height: '300px', selectedIndex: 0 });
        el.querySelector('.virtual-list-item[data-key="b"]').click(); await frame();
        const a = vlSel(el);
        el.selectedIndex = 2; await frame();
        const got = [a, vlSel(el)]; el.remove();
        assert.deepEqual(got, ['b', 'c']);
    });
    it('E9d virtual-list: user clicks a row, page changes selectedIndex while detached', async () => {
        const el = await mountWith('cl-virtual-list', { items: vlItems(), keyFn: i => i.id, selectable: true, height: '300px', selectedIndex: 0 });
        el.querySelector('.virtual-list-item[data-key="b"]').click(); await frame();
        el.remove(); el.selectedIndex = 2; document.body.appendChild(el); await frame(); await frame();
        const got = vlSel(el); el.remove();
        assert.equal(got, 'c');
    });
    it('E10 virtual-list: selectedIndex fixed at 0 while items reorder', async () => {
        const el = await mountWith('cl-virtual-list', { items: vlItems(), keyFn: i => i.id, selectable: true, height: '300px', selectedIndex: 0 });
        el.items = [{ id: 'c' }, { id: 'b' }, { id: 'a' }]; await frame();
        const got = vlSel(el); el.remove();
        assert.equal(got, 'a', 'selection follows the key (1.3 behaviour)');
    });
    it('E11 virtual-list: selectedIndex 1 -> 2 -> -1 keeps c (existing C1 contract)', async () => {
        const el = await mountWith('cl-virtual-list', { items: vlItems(), keyFn: i => i.id, selectable: true, height: '300px', selectedIndex: 1 });
        const s = [vlSel(el)];
        el.selectedIndex = 2; await frame(); s.push(vlSel(el));
        el.selectedIndex = -1; await frame(); s.push(vlSel(el));
        el.remove();
        assert.deepEqual(s, ['b', 'c', 'c']);
    });
});

describe('Drafts and derived values: more rows (round 3, C1-C4, C6)', function(it) {
    it('P6 autocomplete: typed text that equals a suggestion value stays as typed', async () => {
        const ac = await mountWith('cl-autocomplete', { delay: 0, suggestions: [{ value: 'apple', label: 'Apple' }] });
        const i = ac.querySelector('input');
        i.value = 'apple'; fire(i, 'input'); await wait(40); await frame();
        const got = ac.querySelector('input').value;
        ac.remove();
        assert.equal(got, 'apple');
    });
    it('P12 virtual-list: selectedIndex changed while detached selects at reattach', async () => {
        const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
        const el = await mountWith('cl-virtual-list', { items, keyFn: i => i.id, selectable: true, height: '300px', selectedIndex: 0 });
        el.remove();
        el.selectedIndex = 2;
        document.body.appendChild(el); await frame(); await frame();
        const got = el.querySelector('.virtual-list-item.selected')?.dataset.key ?? null;
        el.remove();
        assert.equal(got, 'c');
    });
    it('C6 calendar single: a Date value selects its day (as 1.2)', async () => {
        const c = await mountWith('cl-calendar', { inline: true, value: new Date(2026, 2, 10) });
        const sel = c.querySelector('.calendar-grid .day.selected');
        const got = [sel ? sel.textContent.trim() : null, c.querySelector('.calendar-header, .month-year, .header-title')?.textContent.includes('2026') ?? null];
        c.remove();
        assert.deepEqual(got, ['10', true], 'selected day, header year');
    });
});

describe('cl-toggle: x-model reset to null after a click shows OFF, as 1.2 (round 3, C5)', function(it) {
    it('null -> click -> null, and null -> click -> false -> null', async () => {
        await import('../../ui/form/toggle.js');
        const got = [];
        for (const viaFalse of [false, true]) {
            const h = await mountHost({ on: null }, host => html`<cl-toggle x-model="on"></cl-toggle>`);
            const t = h.querySelector('cl-toggle');
            t.querySelector('.cl-toggle-wrapper').click(); await frame();
            if (viaFalse) { h.state.on = false; await frame(); }
            h.state.on = null; await frame(); await frame();
            got.push(t.querySelector('.toggle-track').classList.contains('checked'));
            h.remove();
        }
        assert.deepEqual(got, [false, false]);
    });
});

describe('cl-code-runner: Reset restores the files the page passed last (round 3, C7)', function(it) {
    it('edit A -> B, the page writes B back, Reset shows B', async () => {
        await import('../../ui/misc/code-runner.js');
        const h = await mountHost({ files: { 'App.js': 'A' } }, host => html`<cl-code-runner files="${host.state.files}"
            on-change="${e => { if (e.detail && e.detail.files) host.state.files = e.detail.files; }}"></cl-code-runner>`);
        const r = h.querySelector('cl-code-runner');
        await frame();
        const ta = r.querySelector('cl-code-editor textarea');
        ta.value = 'B'; ta.dispatchEvent(new Event('input', { bubbles: true }));
        await wait(700); await frame();
        const echoed = h.state.files['App.js'];
        r.reset(); await frame();
        const got = r.querySelector('cl-code-editor textarea').value;
        h.remove();
        assert.deepEqual([echoed, got], ['B', 'B']);
    });
});

// C11: these already judge the draft against the incoming value; pinned, no rewrite.
describe('Drafts that already compare with the incoming value (round 3, C11)', function(it) {
    it('cl-otp: typed boxes survive an unrelated prop change; a page value replaces them', async () => {
        await import('../../ui/form/otp.js');
        const o = await mountWith('cl-otp', { length: 4, value: '' });
        const boxes = () => [...o.querySelectorAll('input')].map(i => i.value).join('');
        const ins = o.querySelectorAll('input');
        ins[0].value = '1'; ins[0].dispatchEvent(new Event('input', { bubbles: true })); await frame();
        ins[1].value = '2'; ins[1].dispatchEvent(new Event('input', { bubbles: true })); await frame();
        const typed = boxes();
        o.mask = true; await frame();
        const afterUnrelated = boxes();
        o.value = '9876'; await frame();
        const afterPage = boxes();
        o.remove();
        assert.deepEqual([typed, afterUnrelated, afterPage], ['12', '12', '9876']);
    });
    it('cl-code-editor: typed text survives an unrelated prop change and a move; a page value replaces it', async () => {
        await import('../../ui/form/code-editor.js');
        const e = await mountWith('cl-code-editor', { value: 'a' });
        const ta = () => e.querySelector('textarea');
        ta().value = 'typed'; ta().dispatchEvent(new Event('input', { bubbles: true })); await frame();
        e.label = 'L'; await frame();
        const afterUnrelated = ta().value;
        await reattach(e);
        const afterMove = ta().value;
        e.value = 'page'; await frame();
        const afterPage = ta().value;
        e.remove();
        assert.deepEqual([afterUnrelated, afterMove, afterPage], ['typed', 'typed', 'page']);
    });
    it('cl-code-runner: its own write echoed back does not re-seed the open file', async () => {
        await import('../../ui/misc/code-runner.js');
        const h = await mountHost({ files: { 'App.js': 'A', 'b.js': 'B' } }, host => html`<cl-code-runner files="${host.state.files}"
            on-change="${e => { if (e.detail && e.detail.files) host.state.files = e.detail.files; }}"></cl-code-runner>`);
        const r = h.querySelector('cl-code-runner'); await frame();
        r.selectFile('b.js'); await frame();
        const ta = r.querySelector('cl-code-editor textarea');
        ta.value = 'B2'; ta.dispatchEvent(new Event('input', { bubbles: true }));
        await wait(700); await frame();
        const got = [r.querySelector('.cl-tab.active')?.textContent.trim(), r.querySelector('cl-code-editor textarea').value, h.state.files['b.js']];
        h.remove();
        assert.deepEqual(got, ['b.js', 'B2', 'B2']);
    });
});
