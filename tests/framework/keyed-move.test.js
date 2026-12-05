/**
 * Keyed moves (plan 2026-11-29-v1x-path, C2). Run on both paths (A2): a browser with
 * Element.prototype.moveBefore takes the atomic path (no unmounted()/mounted()); the
 * forced fallback - and every browser without moveBefore - delivers the pair.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html, each, flushSync, moveNode } from '../../lib/framework.js';
import { setForceMoveFallback, usesMoveBefore } from '../../lib/core/dom-move.js';
import { keepScroll } from '../../lib/utils.js';
import * as fw from '../../lib/framework.js';
import '../../ui/selection/dropdown.js';
import '../../ui/panel/tabview.js';
import '../../ui/data/datatable.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

const log = [];
class Row extends Component {
    static props = { name: '' };
    mounted() { log.push('m:' + this.props.name); }
    unmounted() { log.push('u:' + this.props.name); }
    template() { return html`<span>${this.props.name}</span>`; }
}
defineComponent('km-row', Row);

class List extends Component {
    state = { items: ['a', 'b', 'c'] };
    template() {
        return html`<div class="list">${each(this.state.items, it => html`<div class="r"><km-row name="${it}"></km-row><cl-dropdown></cl-dropdown></div>`, it => it)}</div>`;
    }
}
defineComponent('km-list', List);

class Panels extends Component {
    state = { items: ['a', 'b', 'c'] };
    template() {
        return html`<div>${each(this.state.items, it => html`<div class="r"><cl-tabview data-k="${it}"></cl-tabview><cl-datatable data-k="${it}"></cl-datatable></div>`, it => it)}</div>`;
    }
}
defineComponent('km-panels', Panels);

async function mountList() {
    const el = document.createElement('km-list');
    document.body.appendChild(el);
    await frame();
    for (const dd of el.querySelectorAll('cl-dropdown')) dd.options = ['x', 'y'];
    await frame();
    log.length = 0;
    return el;
}

for (const fallback of [false, true]) {
    const label = fallback ? 'fallback' : 'moveBefore';
    describe(`C2 keyed moves (${label} path)`, function(it) {
        it(`${label}: path in use is reported`, () => {
            setForceMoveFallback(fallback);
            const atomic = usesMoveBefore();
            setForceMoveFallback(false);
            console.log(`[C2] ${label} test: moveBefore path ${atomic ? 'RUNS' : 'DOES NOT RUN'} in this browser`);
            assert.ok(true);
        });

        it(`${label}: a keyed reverse delivers unmounted()/mounted() only on the fallback`, async () => {
            setForceMoveFallback(fallback);
            try {
                const el = await mountList();
                flushSync(() => { el.state.items = ['c', 'b', 'a']; });
                await frame();
                const names = [...el.querySelectorAll('km-row')].map(r => r.props.name);
                const unmounts = log.filter(e => e.startsWith('u:')).length;
                const mounts = log.filter(e => e.startsWith('m:')).length;
                el.remove();
                assert.deepEqual(names, ['c', 'b', 'a'], 'order after reverse');
                if (usesMoveBeforeFor(fallback)) assert.deepEqual([unmounts, mounts], [0, 0], `atomic moves: no lifecycle (${log.join(' ')})`);
                else assert.ok(unmounts === mounts && unmounts > 0, `fallback: balanced pairs (${log.join(' ')})`);
            } finally { setForceMoveFallback(false); }
        });

        it(`${label}: a dropdown in a moved row opens after the reverse (no dead overlay)`, async () => {
            setForceMoveFallback(fallback);
            try {
                const el = await mountList();
                flushSync(() => { el.state.items = ['c', 'b', 'a']; });
                await frame();
                const dd = el.querySelector('cl-dropdown');
                await dd.openPanel(); await frame();
                const open = dd._overlay.isOpen;
                el.remove();
                assert.ok(open, 'moved row dropdown opens');
            } finally { setForceMoveFallback(false); }
        });

        it(`${label}: cl-tabview and cl-datatable rows keep their state through a keyed reverse`, async () => {
            setForceMoveFallback(fallback);
            try {
                const el = document.createElement('km-panels');
                document.body.appendChild(el); await frame();
                const byKey = (sel, k) => el.querySelector(`${sel}[data-k="${k}"]`);
                byKey('cl-tabview', 'a').state.activeindex = 2;
                byKey('cl-datatable', 'a').state.sortfield = 'name';
                await frame();
                flushSync(() => { el.state.items = ['c', 'b', 'a']; });
                await frame();
                const got = [byKey('cl-tabview', 'a').state.activeindex, byKey('cl-datatable', 'a').state.sortfield,
                    el.querySelector('cl-tabview').dataset.k];
                el.remove();
                assert.deepEqual(got, [2, 'name', 'c'], 'state kept, order reversed');
            } finally { setForceMoveFallback(false); }
        });

        it(`${label}: focus survives moveNode(); scroll with keepScroll`, async () => {
            setForceMoveFallback(fallback);
            try {
                const a = document.createElement('div'), b = document.createElement('div');
                const box = document.createElement('div');
                box.style.cssText = 'height:50px;overflow:auto';
                box.innerHTML = '<div style="height:500px"></div><input>';
                a.appendChild(box); document.body.append(a, b);
                box.scrollTop = 120;
                await frame();
                box.querySelector('input').focus({ preventScroll: true });
                const top = box.scrollTop;
                const restore = keepScroll([box]);
                moveNode(box, b);
                restore();
                const got = [box.parentNode === b, document.activeElement === box.querySelector('input'), box.scrollTop];
                a.remove(); b.remove();
                assert.deepEqual(got, [true, true, top], 'moved, focus kept, scrollTop kept');
            } finally { setForceMoveFallback(false); }
        });
    });
}

function usesMoveBeforeFor(fallback) {
    setForceMoveFallback(fallback);
    const r = usesMoveBefore();
    setForceMoveFallback(fallback);
    return r;
}

// Scroll preservation is opt-in (review r4, plan 1.4): `onReorder: keepScroll` on the
// list. Through the renderer, on both paths, a partial and a mixed reconcile.
describe('keyed lists: onReorder + keepScroll', function (it) {
    let n = 0;
    function defineList() {
        const tag = 'km-scroll-' + (++n);
        const calls = [];
        const onReorder = (nodes) => { calls.push(nodes.length); return keepScroll(nodes); };
        defineComponent(tag, class extends Component {
            state = { rows: ['a', 'b', 'c', 'd', 'e', 'f'] };
            template() {
                return html`<div>${each(this.state.rows, r => html`<div class="row" data-k="${r}"><div class="sc" style="height:20px;overflow:auto"><div style="height:200px">${r}</div></div></div>`, r => r, { onReorder })}</div>`;
            }
        });
        return { tag, calls };
    }
    const tops = (el) => Object.fromEntries([...el.querySelectorAll('.row')].map(r => [r.dataset.k, r.querySelector('.sc').scrollTop]));
    async function mounted(tag) {
        const el = document.createElement(tag); document.body.appendChild(el); await frame();
        el.querySelectorAll('.sc').forEach((s, i) => { s.scrollTop = 10 + i; });
        await frame();
        return el;
    }
    for (const fallback of [false, true]) {
        const label = fallback ? 'fallback (insertBefore)' : 'default path';
        it(`${label}: a partial move keeps every row's scroll; called once per moving update`, async () => {
            setForceMoveFallback(fallback);
            try {
                const { tag, calls } = defineList();
                const el = await mounted(tag);
                flushSync(() => { el.state.rows = ['a', 'c', 'd', 'b', 'e', 'f']; });
                const got = tops(el);
                flushSync(() => { el.state.rows = [...el.state.rows, 'g']; });   // nothing moves
                el.remove();
                assert.deepEqual(got, { a: 10, c: 12, d: 13, b: 11, e: 14, f: 15 }, 'scrollTop per row after the move');
                assert.deepEqual(calls, [6], 'once, with the six reused rows; not for an append');
            } finally { setForceMoveFallback(false); }
        });
        it(`${label}: a mixed add/remove/move keeps the reused rows' scroll`, async () => {
            setForceMoveFallback(fallback);
            try {
                const { tag } = defineList();
                const el = await mounted(tag);
                flushSync(() => { el.state.rows = ['f', 'a', 'c', 'x', 'd', 'e']; });
                const got = tops(el);
                el.remove();
                assert.deepEqual(got, { f: 15, a: 10, c: 12, x: 0, d: 13, e: 14 }, 'b removed, x added, f moved first');
            } finally { setForceMoveFallback(false); }
        });
    }
});


describe('keyed lists: onReorder returning nothing', function (it) {
    it('is called once per moving update when it returns undefined (review r5, C9)', async () => {
        const tag = 'km-reorder-void';
        let calls = 0;
        defineComponent(tag, class extends Component {
            state = { rows: ['a', 'b', 'c', 'd'] };
            template() {
                return html`<div>${each(this.state.rows, r => html`<div class="row">${r}</div>`, r => r, { onReorder() { calls++; } })}</div>`;
            }
        });
        const el = document.createElement(tag); document.body.appendChild(el); await frame();
        flushSync(() => { el.state.rows = ['d', 'c', 'b', 'a']; });
        const order = [...el.querySelectorAll('.row')].map(r => r.textContent).join('');
        el.remove();
        assert.equal(order, 'dcba');
        assert.equal(calls, 1, 'one call for one reconcile, not one per moved row');
    });
});

describe('move fallback flag is public', it => {
    it('lib/framework.js exports setForceMoveFallback and usesMoveBefore', () => {
        assert.equal(typeof fw.setForceMoveFallback, 'function', 'setForceMoveFallback exported');
        assert.equal(typeof fw.usesMoveBefore, 'function', 'usesMoveBefore exported');
        const has = typeof Element.prototype.moveBefore === 'function';
        try {
            fw.setForceMoveFallback(true);
            assert.equal(fw.usesMoveBefore(), false, 'forced: fallback');
            fw.setForceMoveFallback(false);
            assert.equal(fw.usesMoveBefore(), has, 'unforced: browser');
        } finally { fw.setForceMoveFallback && fw.setForceMoveFallback(false); }
    });
});
