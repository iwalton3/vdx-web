/**
 * cl-dialog dialog-style; a declared `style` prop warns at definition (plan 2026-11-29-v1x-path, D5).
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, Component, html } from '../../lib/framework.js';
import '../../ui/overlay/dialog.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

describe('D5: dialog-style and the style prop', function (it) {
    it('dialog-style styles the dialog box; style="" still lands on the host', async () => {
        const wrap = document.createElement('div');
        wrap.innerHTML = '<cl-dialog header="D" dialog-style="width: 321px" style="color: red"><p>x</p></cl-dialog>';
        document.body.appendChild(wrap);
        const d = wrap.firstElementChild;
        await frame();
        d.visible = true; await frame();
        const box = d.querySelector('.cl-dialog');
        const got = [box && box.style.width, d.style.color];
        d.visible = false; await frame(); wrap.remove(); document.body.style.overflow = '';
        assert.deepEqual(got, ['321px', 'red'], '[dialog box width, host color]');
    });

    it('a declared style prop warns at definition', () => {
        const warns = []; const w = console.warn; console.warn = (...a) => { warns.push(a.join(' ')); };
        try {
            defineComponent('d5-style-prop', class extends Component { static props = { style: '' }; template() { return html`<i></i>`; } });
        } finally { console.warn = w; }
        assert.equal(warns.filter(m => m.includes('"style" prop is never delivered')).length, 1, warns.join(' | '));
    });
});
