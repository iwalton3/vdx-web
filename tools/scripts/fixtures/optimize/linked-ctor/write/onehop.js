import { Component, defineComponent, html } from '../lib/framework.js';
import { linked } from '../lib/utils.js';
class Y extends Component {
    static props = { selectedKey: null, selectedIndex: -1 };
    constructor(props) {
        super(props);
        this.state = { selectedKey: linked(() => this.props.selectedKey) };
        this._pick(props.selectedIndex);
    }
    _pick(i) { this.state.selectedKey = 'k' + i; }
    template() { return html`<b>${this.state.selectedKey}</b>`; }
}
defineComponent('y-ctor-write', Y);
