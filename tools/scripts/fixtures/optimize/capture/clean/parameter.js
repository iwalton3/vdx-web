// B's parameter is not A's captured local, though it has its name.
import { Component, html, contain, each, defineComponent } from '../../../../../../lib/framework.js';
class A extends Component { state = { q: 'a' }; template() { const label = this.state.q; return html`<p>${label}</p>`; } }
class B extends Component { pick(label) { return contain(() => html`<i>${label}</i>`); } template() { return html`${this.pick('x')}`; } }
defineComponent('x-cap-a', A); defineComponent('x-cap-b', B);
