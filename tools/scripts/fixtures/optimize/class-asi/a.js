import { Component, html, defineComponent } from '../lib/framework.js';
export class A extends Component {
    static props = { value: '' }

    // a comment between two class fields: its newline is the only separator
    static model = 'value';
    static styles = `b { color: red; }`
    /* a block comment
       spanning lines */
    label = 'x'
    /* a block comment
       ending mid-line */ static tag = 'y'
    /* a block comment
       before a private field (C18) */
    #p = 'two'
    obj = {} /* a
       b */ #q = []
    hint = 'z' /* a
       b */ #r = 'four'
    template() { return html`<b>${this.props.value}</b>`; }
}
defineComponent('x-a', A);
