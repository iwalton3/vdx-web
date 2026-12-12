// Captured in the template body and read in a slot: correct, only coarse. Advice, with --verbose.
import { Component, html, contain, each, defineComponent } from '../../../../../../lib/framework.js';
class A extends Component { state = { q: 'a' }; template() { const label = this.state.q; return html`<p>${label}</p>`; } }
defineComponent('x-cap-body', A);
