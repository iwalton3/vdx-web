/**
 * Controllers and overlays survive a disconnect/reconnect (plan 2026-11-29-v1x-path, C1).
 * destroy() means "release until next use": the next open() / handler call / attach()
 * re-arms it. The moves here are plain remove + append - the path every browser without
 * Element.prototype.moveBefore takes, and the one that delivers unmounted()/mounted().
 */

import { describe, assert } from './test-runner.js';
import { reactive, flushRenders } from '../../lib/framework.js';
import { createAnchoredOverlay } from '../../lib/overlay.js';
import { createRowGestures } from '../../lib/gestures.js';
import { createWindowing } from '../../lib/windowing.js';
import '../../ui/selection/dropdown.js';
import '../../ui/selection/multiselect.js';
import '../../ui/selection/autocomplete.js';
import '../../ui/form/calendar.js';
import '../../ui/overlay/tooltip.js';
import '../../ui/overlay/popover.js';
import '../../ui/overlay/action-menu.js';
import '../../ui/overlay/context-menu.js';
import '../../ui/overlay/dialog.js';

const tick = () => new Promise(r => setTimeout(r, 0));
const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// A plain move: disconnect, reconnect (unmounted() then mounted()).
async function move(el) {
    const parent = el.parentNode;
    el.remove();
    parent.appendChild(el);
    await frame();
}

describe('C1: controllers re-arm after destroy()', function(it) {
    it('overlay: open(); destroy(); open() -> open again', async () => {
        const host = document.createElement('div');
        const panel = document.createElement('div');
        panel.setAttribute('popover', 'manual');
        host.appendChild(panel); document.body.appendChild(host);
        const o = createAnchoredOverlay(host, { anchor: host, panel });
        o.open(); o.destroy();
        const afterDestroy = o.isOpen;
        o.open();
        const reopened = o.isOpen;
        o.destroy(); host.remove();
        assert.deepEqual([afterDestroy, reopened], [false, true], 'closed by destroy(), reopened by open()');
    });

    it('gestures: a row-gesture controller works again after destroy()', async () => {
        const host = document.createElement('div'); document.body.appendChild(host);
        let taps = 0;
        const g = createRowGestures(host, { itemHeight: 20, count: () => 1, onTap: () => { taps++; } });
        g.destroy();
        g.click(0, new MouseEvent('click'));
        host.remove();
        assert.equal(taps, 1, 'tap after destroy()');
    });

    it('windowing: destroy() then attach() re-arms - a count change updates the range', async () => {
        const host = document.createElement('div');
        host.style.cssText = 'height:200px;overflow:auto';
        document.body.appendChild(host);
        const st = reactive({ n: 0 });
        const w = createWindowing(host, { itemHeight: 20, count: () => st.n });
        await tick();
        w.destroy();
        w.attach();
        st.n = 100; flushRenders(); await tick();
        const end = w.visibleEnd;
        w.destroy(); host.remove();
        assert.ok(end > 0, `visibleEnd after re-attach and a count change: ${end}`);
    });

    it('windowing: destroy() releases the count subscription until attach()', async () => {
        const host = document.createElement('div');
        host.style.cssText = 'height:200px;overflow:auto';
        document.body.appendChild(host);
        const st = reactive({ n: 0 });
        const w = createWindowing(host, { itemHeight: 20, count: () => st.n });
        await tick();
        w.destroy();
        st.n = 100; flushRenders(); await tick();
        const end = w.visibleEnd;
        host.remove();
        assert.equal(end, 0, `visibleEnd while released: ${end}`);
    });

    it('windowing control: without destroy(), a count change updates the range', async () => {
        const host = document.createElement('div');
        host.style.cssText = 'height:200px;overflow:auto';
        document.body.appendChild(host);
        const st = reactive({ n: 0 });
        const w = createWindowing(host, { itemHeight: 20, count: () => st.n });
        await tick();
        st.n = 100; flushRenders(); await tick();
        const end = w.visibleEnd;
        w.destroy(); host.remove();
        assert.ok(end > 0, `visibleEnd after a count change: ${end}`);
    });
});

// Each overlay cl-* creates its overlay controller once (constructor) and
// destroys it in unmounted(). After a move it must still open.
const OVERLAYS = [
    ['cl-dropdown', '<cl-dropdown></cl-dropdown>', el => el.openPanel()],
    ['cl-multiselect', '<cl-multiselect></cl-multiselect>', el => el.openPanel()],
    ['cl-autocomplete', '<cl-autocomplete></cl-autocomplete>', async el => {
        el.state.suggestions = ['a', 'b']; el.state.showSuggestions = true; await el._syncOverlay();
    }],
    ['cl-calendar', '<cl-calendar></cl-calendar>', async el => { el.state.showPicker = true; await el._openPicker(); }],
    ['cl-tooltip', '<cl-tooltip text="t"><button>x</button></cl-tooltip>', el => el.show()],
    ['cl-popover', '<cl-popover><button slot="trigger">x</button><p>body</p></cl-popover>', el => el.show()],
    ['cl-action-menu', '<cl-action-menu></cl-action-menu>', el => {
        el.props.items = [{ label: 'a' }]; return el.openMenu();
    }],
    ['cl-context-menu', '<cl-context-menu></cl-context-menu>', el => {
        el.props.items = [{ label: 'a' }]; return el.open(10, 10);
    }],
];

describe('C1: overlay components open after a move', function(it) {
    for (const [tag, markup, open] of OVERLAYS) {
        it(`${tag}: moved, then opened`, async () => {
            const wrap = document.createElement('div');
            wrap.innerHTML = markup;
            if ('options' in wrap.firstElementChild) wrap.firstElementChild.options = ['a', 'b'];
            document.body.appendChild(wrap);
            await frame();
            const el = wrap.firstElementChild;
            await move(el);
            await open(el);
            await frame();
            const isOpen = el._overlay.isOpen;
            wrap.remove();
            assert.ok(isOpen, `${tag}: overlay open after a move`);
        });
    }

    it('cl-dropdown inside a reopened cl-dialog opens again', async () => {
        const wrap = document.createElement('div');
        wrap.innerHTML = '<cl-dialog header="D"><cl-dropdown></cl-dropdown></cl-dialog>';
        wrap.querySelector('cl-dropdown').options = ['a', 'b'];
        document.body.appendChild(wrap);
        const dialog = wrap.firstElementChild;
        await frame();
        dialog.visible = true; await frame();
        dialog.visible = false; await frame();
        dialog.visible = true; await frame();
        const dd = dialog.querySelector('cl-dropdown');
        await dd.openPanel(); await frame();
        const isOpen = dd._overlay.isOpen;
        wrap.remove(); document.body.style.overflow = '';
        assert.ok(isOpen, 'dropdown opens on the second showing of its dialog');
    });
});
