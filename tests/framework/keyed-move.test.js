/**
 * Keyed moves (plan 2026-11-29-v1x-path, C2). Run on both paths (A2): a browser with
 * Element.prototype.moveBefore takes the atomic path (no unmounted()/mounted()); the
 * forced fallback - and every browser without moveBefore - delivers the pair.
 */

import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html, each, flushSync, moveNode } from '../../lib/framework.js';
import { setForceMoveFallback, usesMoveBefore } from '../../lib/core/dom-move.js';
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
                byKey('cl-tabview', 'a').state.activeTab = 2;
                byKey('cl-datatable', 'a').state.sortBy = 'name';
                await frame();
                flushSync(() => { el.state.items = ['c', 'b', 'a']; });
                await frame();
                const got = [byKey('cl-tabview', 'a').state.activeTab, byKey('cl-datatable', 'a').state.sortBy,
                    el.querySelector('cl-tabview').dataset.k];
                el.remove();
                assert.deepEqual(got, [2, 'name', 'c'], 'state kept, order reversed');
            } finally { setForceMoveFallback(false); }
        });

        it(`${label}: focus and scroll survive moveNode()`, async () => {
            setForceMoveFallback(fallback);
            try {
                const a = document.createElement('div'), b = document.createElement('div');
                const box = document.createElement('div');
                box.style.cssText = 'height:50px;overflow:auto';
                box.innerHTML = '<div style="height:500px"></div><input>';
                a.appendChild(box); document.body.append(a, b);
                box.scrollTop = 120;
                await frame();   // the scroll event registers the element as scrolled
                box.querySelector('input').focus({ preventScroll: true });
                const top = box.scrollTop;
                moveNode(box, b);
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
