import { defineComponent, Component, html } from '../../../../../../lib/framework.js';
class StaticProp extends Component {
    static props = { label: '', _isMounted: false };
    template() { return html`<p>${this.props.label}</p>`; }
}
defineComponent('in-static-prop', StaticProp);
