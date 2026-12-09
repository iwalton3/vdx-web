import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html, each } from '/lib/framework.js';
import { out, frame } from '/probes/rec.js';
class R extends Component { static props = { k: '' }; template() { return html`<i>${this.props.k}</i>`; } }
defineComponent('p06b-row', R);
class L extends Component { constructor() { super(); this.state = { rows: ['a', 'b', 'c'] }; }
    template() { return html`<div>${each(this.state.rows, r => html`<p06b-row k="${r}" tabindex="0"></p06b-row>`, r => r)}</div>`; } }
defineComponent('p06b-list', L);
describe('p06b focused component host', function (it) {
    it('host focused, keyed move', async () => {
        const el = document.createElement('p06b-list'); document.body.appendChild(el); await frame();
        const host = el.querySelectorAll('p06b-row')[2]; host.focus();
        const before = document.activeElement === host;
        el.state.rows = ['c', 'a', 'b']; await frame();
        out('hostFocus', { hasMoveBefore: typeof Element.prototype.moveBefore === 'function', before, after: document.activeElement === host });
        el.remove();
    });
});
