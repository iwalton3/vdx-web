// What test-optimize.mjs expects of the `case:` lines of live-slots/a.js
import { Component, html, when, each, defineComponent } from '../../../../../lib/framework.js';
class A extends Component {
    state = { time: 0, label: 'a', on: true, items: [] };
    code = 'html`<p>${this.state.time}</p>`';                                       // case: a template spelled in a string
    template() {
        const label = this.state.label;
        const cart = this.stores.cart;
        return html`
            <p>${html.live(() => (this.state.time + label))}</p>                                       <!-- case: a captured name in a wrapped slot stays as written -->
            <p>${html.live(() => (cart.count))}</p>                                                    <!-- case: a member of a captured store is wrapped -->
            <p>${label}</p>                                                         <!-- case: a captured primitive is left alone -->
            <button on-click="${this.state.on ? this.b : this.a}">x</button>        <!-- case: a handler slot is left alone -->
            <button title="${html.live(() => (this.state.label))}">x</button>                          <!-- case: an attribute slot is wrapped -->
            ${when(this.state.on, () => html`<b>${html.live(() => (this.state.time))}</b>`)}           <!-- case: when() is left alone, a slot in its branch is wrapped -->
            ${each(this.state.items, i => html`<li>${html.live(() => (i.name + this.state.time))}</li>`)} <!-- case: each() is left alone, a slot in its row is wrapped -->
        `;
    }
}
defineComponent('x-live-slots', A);
