import { Component, defineComponent, html } from '../lib/framework.js';
import { linked } from '../lib/utils.js';
// Neither write is a constructor write to a linked key: the lint must stay quiet.
class Z extends Component {
    static props = { selectedKey: null };
    constructor(props) {
        super(props);
        this.state = { selectedKey: linked(() => this.props.selectedKey), plain: 0 };
        this.state.plain = 1;
        this._setup();
    }
    _setup() { this.state.plain = 2; }
    mounted() { this.state.selectedKey = 'k'; }
    _later() { this.state.selectedKey = 'j'; }
    template() { return html`<b>${this.state.selectedKey}</b>`; }
}
defineComponent('z-ctor-clean', Z);
