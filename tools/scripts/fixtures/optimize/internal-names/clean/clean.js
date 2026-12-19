import { defineComponent, Component, html } from '../../../../../../lib/framework.js';
// a name of its own, a read of an internal, a comparison, and a class that is no component
class Clean extends Component {
    static props = { label: '' };
    _mine = 1;
    mounted() { this._mounted = true; if (this._isMounted === true) this._seen = this._ready; }
    template() { return html`<p>${this.props.label}</p>`; }
}
defineComponent('in-clean', Clean);
class Helper { constructor() { this._isMounted = false; } }
export { Helper };
// '_isMounted: x' in a string, and this._ready = 1 in a comment
const note = '_isMounted: 1';
