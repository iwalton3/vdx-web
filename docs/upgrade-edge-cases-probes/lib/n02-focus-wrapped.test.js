// Upgrading 2 / api-reference moveNode: "focus is put back on a native row". A native row that
// contains a component whose template holds the focused input.
import { describe } from '/tests/framework/test-runner.js';
import * as F from '/lib/framework.js';
const { defineComponent, Component, html, each } = F;
const moveNode = F.moveNode || ((n, p, b) => p.insertBefore(n, b));
import { out, frame } from '/probes/rec.js';
class In extends Component { static props = { k: '' }; template() { return html`<input class="in" data-k="${this.props.k}">`; } }
defineComponent('n02-in', In);
class L extends Component {
    constructor() { super(); this.state = { rows: ['a', 'b', 'c'] }; }
    template() { return html`<div>${each(this.state.rows, r => html`<li><n02-in k="${r}"></n02-in></li>`, r => r)}</div>`; }
}
defineComponent('n02-list', L);
describe('n02', it => {
    it('native row wrapping a component', async () => {
        if (F.setForceMoveFallback && window.__force) F.setForceMoveFallback(true);
        const el = document.createElement('n02-list'); document.body.appendChild(el); await frame();
        const inp = el.querySelector('[data-k="c"]'); inp.focus(); inp.value = 'typed';
        el.state.rows = ['c', 'a', 'b']; await frame();
        const now = el.querySelector('[data-k="c"]');
        out('keyedNativeWrapsComp', { hasMoveBefore: typeof Element.prototype.moveBefore === 'function',
            uses: F.usesMoveBefore ? F.usesMoveBefore() : 'n/a', inputStillConnected: inp.isConnected,
            focusKept: document.activeElement === inp, active: document.activeElement.tagName, newValue: now.value });
        el.remove();
        // moveNode of a native <div> wrapping a component
        const host = document.createElement('div'); host.innerHTML = '<span>x</span><div class="w"><n02-in k="z"></n02-in></div>';
        document.body.appendChild(host); await frame();
        const i2 = host.querySelector('input'); i2.focus();
        moveNode(host.querySelector('.w'), host, host.firstChild); await frame();
        out('moveNodeNativeWrapsComp', { focusKept: document.activeElement === i2, i2Connected: i2.isConnected, active: document.activeElement.tagName });
        host.remove();
        if (F.setForceMoveFallback) F.setForceMoveFallback(false);
    });
});
