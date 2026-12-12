// The second component of a file, after text that only looks like a template() and an unbalanced brace.
import { Component, html, contain, defineComponent } from '../../../../../../lib/framework.js';
// template() { return 1; }
class One extends Component { template() { const open = '{{{{'; return html`<p>${open}</p>`; } }
class Two extends Component {
    state = { q: 'a' };
    template() { const name = this.state.q; return html`${contain(() => html`<i>${name}</i>`)}`; }
}
defineComponent('x-cap-one', One); defineComponent('x-cap-two', Two);
