/**
 * cl-textarea autoresize under the reset recipe: a change listener writes the page's state, then
 * calls reset('value'). The height follows the text the field shows, not the text that was typed.
 */
import { describe, assert } from './test-runner.js';
import { defineComponent, html, Component } from '../../lib/framework.js';
import '../../ui/form/textarea.js';

const settle = async () => { for (let i = 0; i < 3; i++) { await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); } };
const type = (input, text) => { input.focus(); input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); };

defineComponent('tar-host', class extends Component {
    constructor(p) { super(p); this.state = { v: '' }; }
    onChange(e, v) { this.state.v = v.length > 20 ? '' : v; e.currentTarget.reset('value'); }
    template() { return html`<cl-textarea autoresize="${true}" value="${this.state.v}" on-change="onChange"></cl-textarea>`; }
});

describe('cl-textarea: reset() resizes', function (it) {
    it('autoresize: after the page clears a long text, the height is the one-line height again', async () => {
        const p = document.createElement('tar-host'); document.body.appendChild(p); await settle();
        const ta = p.querySelector('textarea');
        type(ta, 'x'); await settle();
        const one = ta.offsetHeight;
        type(ta, 'line\nline\nline\nline\nline\nline\nline\nline'); await settle();
        const got = { box: ta.value, h: ta.offsetHeight };
        p.remove();
        assert.deepEqual(got, { box: '', h: one });
    });
});
