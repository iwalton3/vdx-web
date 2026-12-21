// T17 fixture: the component the page fixture (t17-page-props.html) uses, declared as site/landing/landing.js
// declares landing-live's props
import { Component, defineComponent, html } from '../../../lib/framework.js';

class PageLive extends Component {
    static props = { base: '', files: '', entry: '', activeFile: '', previewLabel: '', iconpos: '' };
    template() { return html`<i></i>`; }
}
defineComponent('page-live', PageLive);
