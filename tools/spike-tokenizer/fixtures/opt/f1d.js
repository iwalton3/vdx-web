import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        let label = this.state.q;
        label /* fallback */ = 'fallback';
        return html`<p>${label}</p>`;
    }
}
