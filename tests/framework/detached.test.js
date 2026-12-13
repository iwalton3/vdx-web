/**
 * A component written while detached (review r4, owner D6: "Fix the detached reads").
 * Getters read the current props and state while detached; a detached prop write
 * bumps the props version (reactive reads and linked() fields see it) but does not
 * call propsChanged - a detached cl-dialog must not lock the page.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, html, contain, Component, createEffect, flushSync, nextRender } from '../../lib/framework.js';
import { linked } from '../../lib/utils.js';
import '../../ui/form/toggle.js';
import '../../ui/overlay/dialog.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const tick = () => new Promise(r => setTimeout(r, 0));
let n = 0;
async function mountWith(tag, props) {
    const el = document.createElement(tag);
    Object.assign(el, props);
    document.body.appendChild(el);
    await frame();
    return el;
}

describe('detached components (review r4, D6)', function (it) {
    it('a getter read after a detached prop write returns the new value', async () => {
        const tag = 'dt-get-' + (++n);
        defineComponent(tag, class extends Component {
            static props = { x: 1 };
            state = { k: 10 };
            get sum() { return Number(this.props.x) + this.state.k; }
            template() { return html`<i>${this.sum}</i>`; }
        });
        const el = await mountWith(tag, {});
        el.remove();
        el.x = 5;
        const detached = el.sum;
        el.state.k = 20;
        const afterState = el.sum;
        document.body.appendChild(el); await frame();
        const shown = el.querySelector('i').textContent;
        el.remove();
        assert.deepEqual([detached, afterState, shown], [15, 25, '25']);
    });

    it('cl-toggle: el.toggle() while detached emits false and shows OFF after reattach (P4)', async () => {
        const t = await mountWith('cl-toggle', { checked: true });
        t.remove();
        const ev = []; t.addEventListener('change', e => ev.push(e.detail.value));
        t.toggle();
        document.body.appendChild(t); await frame(); await frame();
        const on = t.querySelector('.toggle-track').classList.contains('checked');
        t.remove();
        assert.deepEqual([ev, on], [[false], false]);
    });

    it('an outside effect reading a linked field sees a detached prop-only change (H2)', async () => {
        const tag = 'dt-h2-' + (++n);
        defineComponent(tag, class extends Component {
            static props = { x: 1 };
            state = { x: linked(() => this.props.x) };
            template() { return html`<i>${this.state.x}</i>`; }
        });
        const el = await mountWith(tag, {});
        const seen = [];
        const e = createEffect(() => { seen.push(el.state.x); });
        el.remove(); await tick();
        el.x = 2; await tick();
        el.state.x = 50; await tick();
        el.x = 3; await tick();
        document.body.appendChild(el); await frame();
        const shown = el.querySelector('i').textContent;
        (e.dispose || e)(); el.remove();
        assert.deepEqual([seen, shown], [[1, 2, 50, 3], '3']);
    });

    it('a linked field following a getter keeps the user value through an unrelated detached prop write (L6)', async () => {
        const tag = 'dt-l6-' + (++n);
        defineComponent(tag, class extends Component {
            static props = { value: 'a', other: 0 };
            get valueText() { return 'T:' + this.props.value; }
            state = { text: linked(() => this.valueText) };
            template() { return html`<i>${this.state.text}</i>`; }
        });
        const el = await mountWith(tag, {});
        el.state.text = 'user'; await frame();
        el.remove();
        el.other = 1;
        document.body.appendChild(el); await frame();
        const kept = el.querySelector('i').textContent;
        el.remove();
        el.value = 'b';
        document.body.appendChild(el); await frame();
        const replaced = el.querySelector('i').textContent;
        el.remove();
        assert.deepEqual([kept, replaced], ['user', 'T:b']);
    });

    it('getter-reading methods act on current values while detached: paginator, dropdown, calendar (arbitration T2)', async () => {
        await import('../../ui/data/paginator.js');
        await import('../../ui/selection/dropdown.js');
        await import('../../ui/form/calendar.js');
        const p = await mountWith('cl-paginator', { first: 0, rows: 10, totalrecords: 50 });
        p.remove();
        const pages = []; p.addEventListener('change', e => pages.push(e.detail.page ?? e.detail.value?.page ?? e.detail));
        p.goToNextPage();
        const d = await mountWith('cl-dropdown', { options: ['a', 'b', 'c'], value: 'b' });
        d.remove();
        let threw = null;
        try { await d.openPanel(); } catch (e) { threw = e.message; }
        const active = d.state.activeIndex;
        const c = await mountWith('cl-calendar', { value: '2026-07-04' });
        c.remove();
        c.state.viewDate = Date.UTC(2020, 0, 1);
        c.togglePicker();
        const view = new Date(c.state.viewDate).getFullYear();
        assert.deepEqual([pages, threw, active, view], [[1], null, 1, 2026]);
    });

    it('a parent\'s first delivery to a not-yet-mounted child does not subscribe the parent to it (attr matrix ingress)', async () => {
        const child = 'dt-ing-c-' + (++n), host = 'dt-ing-h-' + n;
        defineComponent(child, class extends Component {
            static props = { p: null, fromUnit: null };
            template() { return html`<i></i>`; }
        });
        const fn = () => 'from-parent';
        // html`` cannot interpolate a tag name: build the template for this child's tag
        const mk = new Function(`return (html, fn) => html\`<${child} p="\${fn}" from-unit="\${fn}"></${child}>\``)();
        defineComponent(host, class extends Component {
            template() { return mk(html, fn); }
        });
        // No wait after connecting: the first render's binding effect has run once,
        // and a re-run would drop whatever it subscribed to
        const h = document.createElement(host); document.body.appendChild(h);
        const c = h.querySelector(child);
        const calls = [];
        c.propsChanged = (k, v) => calls.push(typeof v === 'function' ? 'fn' : v);
        flushSync(() => { c.p = 'xyz'; });
        flushSync(() => { c.fromUnit = 'abc'; });
        const got = [c.props.p, c.props.fromUnit, calls];
        h.remove();
        assert.deepEqual(got, ['xyz', 'abc', ['xyz', 'abc']]);
    });

    it('a detached prop write calls no propsChanged: a detached cl-dialog does not lock the page', async () => {
        const d = await mountWith('cl-dialog', { visible: false, modal: true });
        d.remove();
        const before = document.body.style.overflow;
        d.visible = true;
        const during = document.body.style.overflow;
        d.visible = false;
        document.body.appendChild(d); await frame();
        const after = document.body.style.overflow;
        d.remove();
        assert.deepEqual([during, after], [before, before]);
    });

    it('a contain() in an element the app takes out and puts back goes on', async () => {
        const tag = 'dt-part-' + (++n);
        defineComponent(tag, class extends Component { state = { t: 0 }; template() { return html`<div><p>${contain(() => html`<b>${this.state.t}</b>`)}</p></div>`; } });
        const el = document.body.appendChild(document.createElement(tag));
        await nextRender();
        const box = el.querySelector('div'), p = el.querySelector('p'), write = async (t) => { el.state.t = t; await nextRender(); return p.textContent; };
        const got = [await write(1)];
        p.remove();
        got.push(await write(2));
        box.appendChild(p);
        got.push(await write(3));
        el.remove();
        assert.deepEqual(got, ['1', '2', '3']);
    });
});
