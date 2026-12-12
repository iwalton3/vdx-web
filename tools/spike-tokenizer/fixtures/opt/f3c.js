import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        let label = this.state.q;
        const obj = {};
        obj . label = 'value';
        return html`<p>${label}</p>`;
    }
}
