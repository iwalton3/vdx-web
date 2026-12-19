import { defineComponent, Component, html } from '../../../../../../lib/framework.js';
class ThisWrite extends Component {
    mounted() { this._isMounted = true; }
    unmounted() {
        this._cleanups ??= [];
    }
    template() { return html`<p></p>`; }
}
defineComponent('in-this-write', ThisWrite);
