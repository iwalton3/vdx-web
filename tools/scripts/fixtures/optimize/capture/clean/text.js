// The name as markup, text and a string inside the contain() is not a read of it.
import { Component, html, contain, each, defineComponent } from '../../../../../../lib/framework.js';
class A extends Component {
    state = { q: 'a' };
    template() {
        const label = this.state.q;
        return html`<p>${label}</p>${contain(() => html`<label title="${'label'}">a label ${this.state.q}</label>`)}`;
    }
}
defineComponent('x-cap-text', A);
