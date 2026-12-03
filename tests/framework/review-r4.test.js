/**
 * Review round 4 (triage 2026-12-02-v1x-review-r4): fixes that stand on their own.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, each, Component } from '../../lib/framework.js';

const tick = (ms = 25) => new Promise(r => setTimeout(r, ms));
let n = 0;
const T = (s) => `rr4-${s}-${++n}`;

describe('review r4: a refused <select> pick does not leave the binding paused (D2)', function (it) {
    it('refuse by writing e.target.value back, then options reload: the bound value shows (K2b, as 1.2)', async () => {
        const p = T('s');
        defineComponent(p, class extends Component {
            state = { v: 'b', opts: ['a', 'b', 'c'], k: 0 };
            refuse(e) { e.target.value = this.state.v; }
            template() { return html`<i>${this.state.k}</i><select value="${this.state.v}" on-change="refuse">${each(this.state.opts, o => html`<option value="${o}">${o}</option>`, o => o)}</select>`; }
        });
        const el = document.createElement(p); document.body.appendChild(el); await tick();
        const sel = el.querySelector('select');
        sel.value = 'c'; sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); await tick();
        const afterRefuse = sel.value;
        el.state.opts = []; await tick(); el.state.opts = ['a', 'b', 'c']; await tick();
        const afterReload = sel.value;
        el.state.k++; await tick();
        const afterRender = sel.value;
        el.remove();
        assert.deepEqual([afterRefuse, afterReload, afterRender], ['b', 'b', 'b']);
    });

    it('a pick never written back is overwritten when options change (no pause; review r5, D1)', async () => {
        const p = T('k');
        defineComponent(p, class extends Component {
            state = { v: 'b', opts: ['a', 'b', 'c'] };
            template() { return html`<select value="${this.state.v}">${each(this.state.opts, o => html`<option value="${o}">${o}</option>`, o => o)}</select>`; }
        });
        const el = document.createElement(p); document.body.appendChild(el); await tick();
        const sel = el.querySelector('select');
        sel.value = 'c'; sel.dispatchEvent(new Event('change', { bubbles: true })); await tick();
        el.state.opts = ['a', 'b', 'c', 'd']; await tick();
        const got = sel.value;
        el.remove();
        assert.equal(got, 'b', 'the bound value is re-applied when options change');
    });
});

describe('review r4: components re-checked on the redesign (2.4, 2.5)', function (it) {
    const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
    const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));
    async function mountWith(tag, props) {
        await import(tag === 'cl-calendar' ? '../../ui/form/calendar.js' : '../../ui/selection/autocomplete.js');
        const el = document.createElement(tag); Object.assign(el, props);
        document.body.appendChild(el); await frame(); await frame();
        return el;
    }

    it('cl-calendar: a Date value changed to another Date updates the text and the view (P1, C28a; as 1.2)', async () => {
        // What the user sees, not state (review r5, C23): the inline picker's month
        // and selected day, and a pop-up calendar's field text
        const c = await mountWith('cl-calendar', { value: new Date(2026, 2, 10), inline: true });
        await import('../../ui/form/input-mask.js');
        const f = await mountWith('cl-calendar', { value: new Date(2026, 2, 10) });
        const month = () => c.querySelector('.month-year-btn').textContent.trim();
        const day = () => c.querySelector('.day.selected')?.textContent.trim() ?? null;
        const field = () => f.querySelector('input').value;
        const before = [month(), day(), field()];
        c.value = new Date(2026, 6, 4); f.value = new Date(2026, 6, 4); await frame(); await frame();
        const got = [...before, month(), day(), field()];
        c.remove(); f.remove();
        assert.deepEqual(got, ['March', '10', '03/10/2026', 'July', '4', '07/04/2026']);
    });

    it('cl-calendar: a page write clears the typed text\'s error (P6, C33)', async () => {
        const c = await mountWith('cl-calendar', { value: '' });
        c.querySelector('cl-input-mask').dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { value: '13/45/2026' } }));
        await frame();
        const before = c.state.inputError;
        c.value = '2026-03-10'; await frame(); await frame();
        const after = [c.state.inputError, c.querySelector('.error-text')];
        c.remove();
        assert.deepEqual([before, ...after], ['Invalid date format', '', null]);
    });

    it('cl-autocomplete: a numeric value with an open list does not throw (P2, C29)', async () => {
        const errs = []; const oe = console.error; console.error = (...a) => { errs.push(a.map(String).join(' ')); };
        let threw = null;
        try {
            const ac = await mountWith('cl-autocomplete', { delay: 0, suggestions: [{ value: 1, label: 'One' }, { value: 2, label: 'Two' }] });
            const i = ac.querySelector('input'); i.value = 'o'; fire(i, 'input'); await tick(30); await frame();
            ac.value = 7; await frame();
            try { ac.suggestions = [{ value: 3, label: 'Three' }]; await frame(); await frame(); } catch (e) { threw = e.message; }
            const field = ac.querySelector('input').value;
            ac.remove();
            assert.deepEqual([threw, errs.length, field], [null, 0, '7']);
        } finally { console.error = oe; }
    });

    it('cl-autocomplete: text typed before a move commits after it (P3, C30; 1.2 dropped it)', async () => {
        const changes = [];
        const ac = await mountWith('cl-autocomplete', { delay: 200, value: 'old' });
        ac.addEventListener('change', e => changes.push(e.detail && e.detail.value));
        const i = ac.querySelector('input'); i.value = 'new'; fire(i, 'input'); await frame();
        ac.remove(); document.body.appendChild(ac); await frame();
        await tick(300); await frame();
        const got = [ac.querySelector('input').value, ac.state.value, changes];
        ac.remove();
        assert.deepEqual(got, ['new', 'new', ['new']]);
    });

    it('cl-autocomplete: a pick inside the debounce is not undone by it (P5, C32; 1.2 undid it)', async () => {
        const changes = [];
        const ac = await mountWith('cl-autocomplete', { delay: 150, suggestions: [{ value: 'apple', label: 'Apple' }, { value: 'apricot', label: 'Apricot' }] });
        ac.addEventListener('change', e => changes.push(e.detail && e.detail.value));
        const i = ac.querySelector('input');
        i.value = 'ap'; fire(i, 'input'); await tick(200); await frame();
        i.value = 'app'; fire(i, 'input');
        ac.querySelector('.suggestion').click(); await frame();
        await tick(250); await frame();
        const got = [i.value, changes[changes.length - 1], !!ac.querySelector('.suggestions-panel')];
        ac.remove();
        assert.deepEqual(got, ['Apple', 'apple', false]);
    });
});
