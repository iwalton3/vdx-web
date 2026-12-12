import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        const label = this.state.q;
        return html`<p>${label}</p>`;
    }
}
