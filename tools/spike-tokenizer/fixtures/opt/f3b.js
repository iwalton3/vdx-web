import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        let label = this.state.q;
        const text = 'label = unrelated';
        return html`<p>${label}${text}</p>`;
    }
}
