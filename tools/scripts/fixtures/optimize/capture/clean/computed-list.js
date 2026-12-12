// A computed list handed to each(): the template re-runs and passes a new one.
import { Component, html, contain, each, defineComponent } from '../../../../../../lib/framework.js';
class A extends Component {
    state = { items: [1, 2], from: 0 };
    template() {
        const visible = this.state.items.slice(this.state.from);
        return html`${each(visible, i => html`<p>${i}</p>`)}`;
    }
}
defineComponent('x-cap-list', A);
