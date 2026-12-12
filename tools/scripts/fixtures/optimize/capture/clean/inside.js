// Read inside the contain() that uses it: directly, and in a row callback within it.
import { Component, html, contain, each, defineComponent } from '../../../../../../lib/framework.js';
class A extends Component {
    state = { q: 'a', items: [1] };
    template() {
        return contain(() => {
            const label = this.state.q;
            return html`<p>${label}</p>`;
        });
    }
}
class B extends Component { template() { return html`<p></p>`; } }
defineComponent('x-cap-in-a', A); defineComponent('x-cap-in-b', B);
