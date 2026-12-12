// Each template() has its own locals: Two's `label` is a parameter, not One's captured local.
import { Component, html, contain, defineComponent } from '../../../../../../lib/framework.js';
class One extends Component { state = { q: 'a' }; template() { const label = this.state.q, open = '{{{{'; return html`<p>${label}${open}</p>`; } }
class Two extends Component {
    state = { q: 'a' };
    template() { return html`${(label => contain(() => html`<i>${label}</i>`))('x')}`; }
}
defineComponent('x-cap-2a', One); defineComponent('x-cap-2b', Two);
