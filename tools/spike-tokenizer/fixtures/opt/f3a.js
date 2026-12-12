import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        let label = this.state.q;
        const pick = (label = 'inner') => label;
        return html`<p>${label}${pick()}</p>`;
    }
}
