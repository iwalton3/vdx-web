import { Component, defineComponent, html } from '../lib/framework.js';
import { linked } from '../lib/utils.js';
class X extends Component {
    static props = { x: null };
    constructor(props) {
        super(props);
        
        this.state = { x: linked(() => this.props.x) };
        const self = this; this.ctl = make({ onPick() { this.state.x = 1; } });
    }
    
    template() { return html`<b>${this.state.x}</b>`; }
}
defineComponent('fx-one', X);
