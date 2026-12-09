import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, memoEach, versionedList, reactive, createEffect } from '/lib/framework.js';
import { createAnchoredOverlay } from '/lib/overlay.js';
import { serialize } from '/lib/debug.js';
import { out, frame } from '/probes/rec.js';
const mount = async (tag) => { const el = document.createElement(tag); document.body.appendChild(el); await frame(); return el; };
const safe = async (fn) => { try { return await fn(); } catch (e) { return 'THREW ' + e.message.slice(0, 80); } };

describe('p09 A-list items', function (it) {
    it('radio x-model dynamic value', async () => {
        class R extends Component { constructor() { super(); this.state = { pick: 'b', opts: ['a', 'b'] }; }
            template() { return html`<input type="radio" name="p09" id="ra" x-model="pick" value="${this.state.opts[0]}"><input type="radio" name="p09" id="rb" x-model="pick" value="${this.state.opts[1]}">`; } }
        defineComponent('p09-radio', R);
        const el = await mount('p09-radio');
        out('radio', { a: el.querySelector('#ra').checked, b: el.querySelector('#rb').checked }); el.remove();
    });
    it('super.mounted from subclass', async () => {
        out('superMounted', await safe(async () => {
            class Base extends Component { template() { return html`<i>b</i>`; } }
            class Sub extends Base { mounted() { super.mounted(); window.__p09ok = true; } }
            defineComponent('p09-sub', Sub);
            const errs = []; const oe = window.onerror; window.onerror = (m) => { errs.push(String(m)); return true; };
            const el = await mount('p09-sub'); window.onerror = oe; el.remove();
            return { ran: !!window.__p09ok, errs };
        }));
    });
    it('versionedList sort return', async () => {
        const vl = versionedList([3, 1, 2]);
        const r = vl.sort();
        out('vlSort', { sameAsList: r === vl, arr: [...r] });
    });
    it('0 in arr / new key undefined', async () => {
        const s = reactive({ arr: [], o: {} });
        let a = 0, b = 0;
        createEffect(() => { a++; void (0 in s.arr); });
        createEffect(() => { b++; void Object.keys(s.o).length; });
        s.arr.push(1); s.o.k = undefined; await frame();
        out('inAndKeys', { inRuns: a, keysRuns: b });
    });
    it('overlay open on a disconnected panel', async () => {
        out('overlayDetached', await safe(async () => {
            const host = document.createElement('div'); document.body.appendChild(host);
            const anchor = document.createElement('button'); host.appendChild(anchor);
            const panel = document.createElement('div'); panel.setAttribute('popover', 'manual');
            const ov = createAnchoredOverlay(host, { anchor, panel });
            let threw = null; try { ov.open(); } catch (e) { threw = e.name + ': ' + e.message.slice(0, 60); }
            const res = { threw, shown: ov.isOpen ?? ov.shown ?? null };
            host.appendChild(panel); await frame();
            res.afterAttach = { open: panel.matches(':popover-open'), shown: ov.isOpen ?? null };
            ov.open(); await frame(); res.reopen = { open: panel.matches(':popover-open'), shown: ov.isOpen ?? null };
            try { ov.close(); ov.destroy(); } catch (e) {}
            host.remove(); return res;
        }));
    });
    it('debug serialize bigint', async () => {
        out('bigint', await safe(() => serialize(10n)));
    });
    it('memoEach first empty', async () => {
        class M extends Component { constructor() { super(); this.state = { items: [] }; }
            template() { return html`<ul>${memoEach(this.state.items, x => html`<li>${x}</li>`, x => x)}</ul>`; } }
        defineComponent('p09-me', M);
        const el = await mount('p09-me');
        el.state.items = [1, 2]; await frame();
        out('memoEachEmpty', el.querySelectorAll('li').length); el.remove();
    });
});
