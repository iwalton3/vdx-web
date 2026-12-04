import { Component, defineComponent, html } from '../lib/framework.js';
defineComponent('x-foo', class extends Component {
    static props = { title: '', on: false };
    title = 'x';
    template() { return html`<p>${this.props.title}</p>`; }
});
export function page() { return html`<x-foo on="false"></x-foo>`; }
