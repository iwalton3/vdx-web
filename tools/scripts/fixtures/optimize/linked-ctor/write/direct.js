import { Component, defineComponent, html } from '../lib/framework.js';
import { linked } from '../lib/utils.js';
class X extends Component {
    static props = { selectedKey: null, selectedIndex: -1 };
    constructor(props) {
        super(props);
        this.state = { selectedKey: linked(() => this.props.selectedKey) };
        this.state.selectedKey = 'k';
    }
    template() { return html`<b>${this.state.selectedKey}</b>`; }
}
defineComponent('x-ctor-write', X);
