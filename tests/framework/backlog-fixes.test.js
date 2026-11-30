/**
 * The v2.x backlog patch-class fixes taken into 1.3 (plan 2026-11-29-v1x-path, F4 and F5).
 * Each check is controlled-vdx's v2x-backlog.md Appendix A row of the same name, red on main.
 */
import { describe, assert } from './test-runner.js';
import * as F from '../../lib/framework.js';
import * as U from '../../lib/utils.js';
import '../../ui/overlay/dialog.js';
import '../../ui/overlay/sidebar.js';
const { defineComponent, Component, html, memoEach, reactive, createEffect, flushEffects, versionedList } = F;

const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
let n = 0;
async function mount(Cls) {
    const tag = `blf-${++n}`;
    defineComponent(tag, Cls);
    const el = document.createElement(tag);
    document.body.appendChild(el);
    await tick();
    return el;
}

describe('F4: parser', function (it) {
    it('PL4: a static suffix after a leading ${} is kept', async () => {
        const el = await mount(class extends Component { template() { return html`<a href="${'x'}/edit" title="${1}-x">a</a>`; } });
        const a = el.querySelector('a');
        const got = [a.getAttribute('href'), a.getAttribute('title')]; el.remove();
        assert.deepEqual(got, ['x/edit', '1-x'], '[href, title]');
    });
    it('PL5: a mismatched close tag closes the matched element', async () => {
        const el = await mount(class extends Component { template() { return html`<div class="t"><ul><li>one</ul>X</div>`; } });
        const got = el.querySelector('.t').lastChild.nodeType === 3 && el.querySelector('ul').nextSibling?.textContent === 'X';
        el.remove();
        assert.ok(got, 'X is after the <ul>, not inside the <li>');
    });
    it('F18: scrollToIndex measures measureElement, not the host (parent mode, 100 px header)', async () => {
        const { createWindowing } = await import('../../lib/windowing.js');
        const scroller = document.createElement('div');
        scroller.style.cssText = 'height:200px;overflow:auto';
        scroller.innerHTML = '<div class="host"><div style="height:100px">header</div><div class="items" style="height:2000px"></div></div>';
        document.body.appendChild(scroller);
        const host = scroller.querySelector('.host'), items = scroller.querySelector('.items');
        const w = createWindowing(host, { itemHeight: 20, count: () => 100, scrollContainer: 'parent', measureElement: () => items });
        await tick();
        w.scrollToIndex(50);
        const top = scroller.scrollTop;
        w.destroy(); scroller.remove();
        assert.equal(top, 1100, 'item 50 at the top: header 100 + 50 x 20');
    });
});

describe('F5: backlog patch fixes', function (it) {
    it('BL2 S8: versionedList.sort() returns the list', () => {
        const list = versionedList([2, 1]);
        assert.ok(list.sort() === list, 'sort() returns the tracked list');
    });
    it('BL5 S20: `0 in arr` re-evaluates after push', () => {
        const a = reactive([]); let present;
        const e = createEffect(() => { present = 0 in a; });
        a.push('x'); flushEffects();
        e.dispose();
        assert.equal(present, true, 'has-trap subscriber after push');
    });
    it('BL6 S21: Object.keys re-evaluates after adding a key whose value is undefined', () => {
        const o = reactive({}); let keys;
        const e = createEffect(() => { keys = Object.keys(o).join(','); });
        o.pending = undefined; flushEffects();
        e.dispose();
        assert.equal(keys, 'pending', 'ITERATE subscriber after new undefined key');
    });
    it('BL12 L4: closing one of two stacked modals keeps the page locked', async () => {
        document.body.style.overflow = '';
        const el = await mount(class extends Component {
            state = { a: false, b: false };
            template() { return html`<cl-dialog visible="${this.state.a}" header="A"><p>a</p></cl-dialog><cl-dialog visible="${this.state.b}" header="B"><p>b</p></cl-dialog>`; }
        });
        el.state.a = true; await tick(); el.state.b = true; await tick();
        el.state.b = false; await tick();
        const afterClose = document.body.style.overflow;
        el.querySelectorAll('cl-dialog')[1].remove(); await tick();
        const afterRemove = document.body.style.overflow;
        el.state.a = false; await tick();
        const afterBoth = document.body.style.overflow;
        el.remove(); document.body.style.overflow = '';
        assert.deepEqual([afterClose, afterRemove, afterBoth], ['hidden', 'hidden', ''], 'body overflow: B closed, B removed, A closed');
    });
    it('BL12 L4: a dialog and a sidebar share the lock', async () => {
        document.body.style.overflow = '';
        const el = await mount(class extends Component {
            state = { d: false, s: false };
            template() { return html`<cl-dialog visible="${this.state.d}" header="D"><p>d</p></cl-dialog><cl-sidebar visible="${this.state.s}"><p>s</p></cl-sidebar>`; }
        });
        el.state.d = true; await tick(); el.state.s = true; await tick();
        el.state.s = false; await tick();
        const r = document.body.style.overflow;
        el.remove(); document.body.style.overflow = '';
        assert.equal(r, 'hidden', 'body overflow with the dialog still open after the sidebar closed');
    });
    it('BL13 N1: a valid current-cache entry is used, not recomputed', async () => {
        let calls = 0;
        const A1 = { id: 1 }, A2 = { id: 1 };
        const el = await mount(class extends Component {
            state = { items: [A1], t: 0 };
            template() { return html`<i>${this.state.t}</i>${memoEach(this.state.items, i => { calls++; return html`<p>${i.id}</p>`; }, i => i.id)}`; }
        });
        el.state.items = [A2]; F.flushRenders();
        const before = calls;
        el.state.t++; F.flushRenders();
        el.remove();
        assert.equal(calls - before, 0, 'mapFn calls on a re-render with nothing changed');
    });
    it('BL14 F2: a memoEach in a plain slot renders pushed rows', async () => {
        const el = await mount(class extends Component {
            state = { rows: [{ id: 1 }] };
            template() { return html`<ul>${memoEach(this.state.rows, r => html`<li>${r.id}</li>`, r => r.id)}</ul>`; }
        });
        el.state.rows.push({ id: 2 }); await tick();
        const got = el.querySelectorAll('li').length; el.remove();
        assert.equal(got, 2, 'rows after push');
    });
    it('BL33 S35: the style scoper passes non-selector and statement at-rules through', async () => {
        const tag = 'blf-s35';
        defineComponent(tag, class extends Component {
            static styles = `@import url("x.css");
@font-face { font-family: X; src: url(x.woff); }
@property --x { syntax: '<length>'; inherits: false; initial-value: 0px; }
@page { margin: 1cm; }
@layer a, b;
.q::after { content: "}"; }
.last { color: red; }`;
            template() { return html`<div class="last">s</div>`; }
        });
        const el = document.createElement(tag); document.body.appendChild(el); await tick();
        const css = document.getElementById(`component-styles-${tag.toUpperCase()}`).textContent;
        el.remove();
        assert.ok(!/blf-s35\s+(font-family|syntax|margin)/.test(css) && /@layer a, b;/.test(css) && /@import url\("x.css"\);/.test(css) &&
            /content: "\}"/.test(css) && /blf-s35 \.last/.test(css), `scoped css: ${css}`);
    });
    it('BL34 S36: memoize recomputes after an in-place push and a reassigned copy', () => {
        const f = U.memoize(a => a.length);
        const arr = [1]; f(arr); arr.push(2);
        assert.equal(f([...arr]), 2, 'result after the copy');
    });
    it('BL34: memoize still caches the same unchanged argument', () => {
        let calls = 0;
        const f = U.memoize(a => { calls++; return a.length; });
        const arr = [1, 2]; f(arr); f(arr); f([...arr]);
        assert.equal(calls, 1, 'one computation for three equal calls');
    });
    it('BL36 S32 pin: a top-level inline handler sees the latest closure', async () => {
        let got;
        const el = await mount(class extends Component {
            state = { n: 0 };
            template() { const n = this.state.n; return html`<button on-click="${() => { got = n; }}">b</button><i>${n}</i>`; }
        });
        el.state.n = 5; await tick();
        el.querySelector('button').click();
        el.remove();
        assert.equal(got, 5, 'handler closure after a re-render');
    });
});
