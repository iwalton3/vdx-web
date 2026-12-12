// Declared in a row callback that is itself inside the contain().
import { Component, html, contain, each, defineComponent } from '../../../../../../lib/framework.js';
class A extends Component {
    state = { q: 'a', items: [1] };
    template() {
        return html`${contain(() => html`${each(this.state.items, i => {
            const label = this.state.q;
            return html`<p>${label}${i}</p>`;
        })}`)}`;
    }
}
defineComponent('x-cap-row', A);
