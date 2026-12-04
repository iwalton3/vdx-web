import { Component, defineComponent, html } from '../lib/framework.js';
class FooNamed extends Component {
    static props = { title: '', on: false };
    title = 'x';
    template() { return html`<p>${this.props.title}</p>`; }
}
defineComponent('x-foo-named', FooNamed);
export function page() { return html`<x-foo-named on="false"></x-foo-named>`; }
