// T15 fixture: a ${} where an attribute name may come throws at render; the tolerant lint parse reads through it
import { Component, defineComponent, html } from '../../../lib/framework.js';

class T15Btn extends Component {
    static props = { size: '' };
    template() { return html`<i></i>`; }
}
defineComponent('t15-btn', T15Btn);

export class T15Uses extends Component {
    template() {
        const x = 1;
        return html`<div>
            ${/* LINT-EXPECT: t15-attr-slot */ html`<t15-btn
                ${/* vdx-lint-disable-next-line t5-props */ ''}
                size="small">x</t15-btn>`}
            ${html`<div ${x}>a</div>`} <!-- LINT-EXPECT: t15-attr-slot -->
            ${html`<input disabled ${x}>`} <!-- LINT-EXPECT: t15-attr-slot -->
            ${html`<div class=${x} title = ${x}>ok</div>`}
            ${html`<p>1 < 2 ${x} y</p>`}
            ${/* vdx-lint-disable-next-line t5-props */ ''}
            <t15-btn size="s">ok</t15-btn>
        </div>`;
    }
}
