import { Component, defineComponent, html } from '../lib/framework.js';
defineComponent('t13-anon-flag', class extends Component {
    static props = { title: '', on: false };
    template() { return html`<p>${this.props.title}</p>`; }
});
export function page() {
    return html`
        <t13-anon-flag on="false"></t13-anon-flag> <!-- LINT-EXPECT: t13-bool-false -->
        <t13-anon-flag title="false"></t13-anon-flag>
    `;
}
