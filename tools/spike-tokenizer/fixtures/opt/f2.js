import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        let label = this.state.q;
        if (label) return html`<p>${label}</p>`;
        label = 'fallback';
        return html`<p>${label}</p>`;
    }
}
