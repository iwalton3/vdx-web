// Sources run-optimized-slots.mjs renders twice: as written, and as tools/optimize.js builds them.
import { Component, defineComponent, html, each } from '/lib/framework.js';
class Base extends Component {
    state = { t: 0, label: 'L0', code: '', items: [{ id: 1, name: 'a' }] };
    inc() { this.state.t += 10; }
}
class First extends Base { template() { const label = this.state.label; return html`<p>${this.state.t + label}</p>`; } }
// a local of a later component in the file
class Second extends Base { template() { const tag = this.state.label; return html`<p>${this.state.t + tag}</p>`; } }
// a method parameter
class Param extends Base { cell(text) { return html`<p>${this.state.t + text}</p>`; } template() { return html`${this.cell(this.state.label)}`; } }
// a row under the same key
class Row extends Base { template() { return html`${each(this.state.items, i => html`<p>${i.name + this.state.t}</p>`, i => i.id)}`; } }
// a helper that returns a keyed list: its nodes must survive a push
class List extends Base { rows(a) { return each(a, i => html`<input>`, i => i.id); } template() { return html`<div>${this.rows(this.state.items)}</div>`; } }
// an event handler
class Handler extends Base { template() { return html`<button on-click="${this.state.t >= 0 ? this.inc : null}">${this.state.t}</button>`; } }
// e0238b97: a computed local that gates a ternary (the OTP example, cl-inplace)
class Otp extends Base { template() { const complete = this.state.code.length === 6; return html`<p>${complete ? 'Complete: ' + this.state.code : 'Waiting'}</p>`; } }
class Inplace extends Base { template() { return html`<div>${this.display()}</div>`; } display() { const isEmpty = this.state.code === ''; return html`<p>${isEmpty ? 'empty' : this.state.code}</p>`; } }
for (const [name, C] of Object.entries({ First, Second, Param, Row, List, Handler, Otp, Inplace })) defineComponent('os-' + name.toLowerCase(), C);
