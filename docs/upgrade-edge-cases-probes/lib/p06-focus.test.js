import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, each } from '/lib/framework.js';
import * as F from '/lib/framework.js'; const moveNode = F.moveNode || ((n, p, b) => p.insertBefore(n, b));
import { out, frame } from '/probes/rec.js';
class R6 extends Component { static props = { k: '' }; template() { return html`<input class="in" data-k="${this.props.k}">`; } }
defineComponent('p06-row', R6);
class L6 extends Component {
    constructor() { super(); this.state = { rows: ['a', 'b', 'c'] }; }
    template() { return html`<div>${each(this.state.rows, r => html`<p06-row k="${r}"></p06-row>`, r => r)}</div>`; }
}
defineComponent('p06-list', L6);
describe('p06 focus on fallback move (1.3 only)', function (it) {
    it('plain moveNode', async () => {
        const host = document.createElement('div'); host.innerHTML = '<span>x</span><p><input id="f"></p>'; document.body.appendChild(host);
        const inp = host.querySelector('#f'); inp.focus();
        const before = document.activeElement === inp;
        moveNode(host.querySelector('p'), host, host.firstChild);
        out('moveNode', { before, after: document.activeElement === inp });
        host.remove();
    });
    it('keyed list', async () => {
        const el = document.createElement('p06-list'); document.body.appendChild(el); await frame();
        const inp = el.querySelector('[data-k="c"]'); inp.focus();
        const before = document.activeElement === inp;
        el.state.rows = ['c', 'a', 'b'];
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
        const mid = document.activeElement === inp;
        await frame();
        out('keyed', { inputStillConnected: inp.isConnected, before, mid, after: document.activeElement === inp, active: document.activeElement.tagName });
        el.remove();
    });
    it('keyed list, rows are native', async () => {
        class L7 extends Component { constructor() { super(); this.state = { rows: ['a', 'b', 'c'] }; }
            template() { return html`<div>${each(this.state.rows, r => html`<p><input data-k="${r}"></p>`, r => r)}</div>`; } }
        defineComponent('p06-list7', L7);
        const el = document.createElement('p06-list7'); document.body.appendChild(el); await frame();
        const inp = el.querySelector('[data-k="c"]'); inp.focus();
        el.state.rows = ['c', 'a', 'b']; await frame();
        out('keyedNative', { after: document.activeElement === inp, active: document.activeElement.tagName });
        el.remove();
    });
});
