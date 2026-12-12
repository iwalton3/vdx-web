// Each name is captured by the contain() that reads it, and freezes there: three errors.
import { Component, html, contain, each, defineComponent } from '../../../../../../lib/framework.js';
class A extends Component {
    state = { q: 'a', n: 1 };
    template() {
        const label = this.state.q;
        const twice = this.state.n * 2;
        const { r = 'none' } = this.state;
        return html`${contain(() => html`<i>${label}</i>`)}${contain(() => html`<b>${twice}</b>`)}${contain(() => html`<u>${r}</u>`)}`;
    }
}
defineComponent('x-capture', A);
