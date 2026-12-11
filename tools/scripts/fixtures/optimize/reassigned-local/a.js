// F3 (1.4 triage): a local written after its declaration must not become its initial path.
import { Component, html, defineComponent } from '../../../../../lib/framework.js';
class A extends Component {
    state = { q: '', n: 0, r: '' };
    template() {
        let label = this.state.q; if (!label) label = 'empty';
        let count = this.state.n; count += 1;
        let k = this.state.n; k++;
        const plain = this.state.r;
        return html`<p>${label}</p><p>${count}</p><p>${k}</p><p>${plain}</p>`;
    }
}
defineComponent('x-reassigned', A);
