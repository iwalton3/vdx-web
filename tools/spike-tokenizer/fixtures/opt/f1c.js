import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        let label = this.state.q;
        for (label of ['fallback']) {}
        return html`<p>${label}</p>`;
    }
}
