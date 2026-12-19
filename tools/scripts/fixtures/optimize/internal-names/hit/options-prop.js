import { defineComponent, html } from '../../../../../../lib/framework.js';
defineComponent('in-options-prop', {
    props: { label: '', _ready: null },
    template() { return html`<p>${this.props.label}</p>`; }
});
