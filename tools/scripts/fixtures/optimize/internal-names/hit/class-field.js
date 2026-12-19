import { defineComponent, Component, html } from '../../../../../../lib/framework.js';
defineComponent('in-class-field', class extends Component {
    _hasRenderError = false;
    template() { return html`<p></p>`; }
});
