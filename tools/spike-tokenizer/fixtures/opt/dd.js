import { Component, html } from '../lib/framework.js';
export class X extends Component {
    template() {
        const { q: qq = 'none' } = this.state;
        return html`<p>${qq}</p>`;
    }
}
