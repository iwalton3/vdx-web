/**
 * cl-input-mask (and cl-calendar's text field, which is one) shows what it emits: not focused, a
 * partial entry "12" shows "12/", the separator after a filled slot, not every later one ("12//").
 */
import { describe, assert } from './test-runner.js';
import '../../ui/form/input-mask.js';
import '../../ui/form/calendar.js';

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
const rows = {
    'mask alone, not focused': ['<cl-input-mask mask="99/99/9999"></cl-input-mask>', false],
    'mask alone, focused, then blurred': ['<cl-input-mask mask="99/99/9999"></cl-input-mask>', true],
    'calendar, not focused': ['<cl-calendar></cl-calendar>', false],
    'calendar, focused, then blurred': ['<cl-calendar></cl-calendar>', true],
};
describe('cl-input-mask: a partial entry shows what it emits', function (it) {
    for (const [name, [markup, focus]] of Object.entries(rows)) it(name, async () => {
        const host = document.createElement('div'); host.innerHTML = markup; document.body.appendChild(host);
        await frame(); await frame();
        const input = host.querySelector('input[type=text]');
        if (focus) { input.focus(); await frame(); }
        input.value = '12'; input.dispatchEvent(new Event('input', { bubbles: true }));
        await frame(); await frame();
        const settled = input.value;
        if (focus) { input.blur(); await frame(); await frame(); }
        const shown = input.value;
        host.remove();
        assert.equal(shown, '12/');
    });
});
