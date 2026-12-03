// A write in a callback the constructor creates runs later, after the marker is installed: clean.
import { Component, defineComponent, html } from '../lib/framework.js';
import { linked } from '../lib/utils.js';
class W extends Component {
    static props = { v: null };
    constructor(props) {
        super(props);
        this.state = { v: linked(() => this.props.v) };
        this._ctl = makeThing({ onDismiss: () => { this.state.v = null; }, onPick: (i) => this._pick(i) });
        window.addEventListener('x', () => this._pick(2));
    }
    _pick(i) { this.state.v = i; }
    template() { return html`<b>${this.state.v}</b>`; }
}
defineComponent('w-cb', W);
