import { Component, defineComponent, html } from '../lib/framework.js';
import { linked } from '../lib/utils.js';
defineComponent('fx-ce', class extends Component {
    static props = { x: null };
    constructor(props) {
        super(props);
        this.state = { x: linked(() => this.props.x) };
        this.state.x = 1;
    }
    template() { return html`<b>${this.state.x}</b>`; }
});
