import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/textarea.js'; import '/ui/form/input-search.js'; import '/ui/form/input-password.js';
import { frames } from './common.js';
// Same, with a trailing DEBOUNCE (80ms) and a 100ms pause mid-typing: the write carries the latest value.
// it was given), while the user keeps typing at 30ms/key. Does the late write overwrite typing?
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const late = (self) => { let t; return (e) => { const v = e.detail.value; clearTimeout(t); t = setTimeout(() => { self.state.v = v; }, 80); }; };
const TPL = {
  'cl-input-text'() { return html`<cl-input-text value="${this.state.v}" on-change="${late(this)}"></cl-input-text>`; },
  'cl-textarea'() { return html`<cl-textarea value="${this.state.v}" on-change="${late(this)}"></cl-textarea>`; },
  'cl-input-search'() { return html`<cl-input-search value="${this.state.v}" on-change="${late(this)}"></cl-input-search>`; },
  'cl-input-password'() { return html`<cl-input-password value="${this.state.v}" on-change="${late(this)}"></cl-input-password>`; },
};
let n = 0;
export default async function () {
  const out = {};
  for (const tag of Object.keys(TPL)) {
    const name = `probe-swd-${++n}`;
    defineComponent(name, class extends Component { state = { v: '' }; template() { return TPL[tag].call(this); } });
    const h = document.createElement(name); document.body.appendChild(h); await frames(3);
    const f = h.querySelector(tag === 'cl-textarea' ? 'textarea' : 'input'); f.focus();
    await window.pptrType('abcd', 30); await sleep(100); await window.pptrType('efgh', 30);
    const right = f.value; await sleep(300); await frames(2);
    out[tag] = { typed: 'abcdefgh', fieldRightAfterTyping: right, fieldAfterLateWrites: f.value, pageState: h.state.v };
    h.remove();
  }
  return out;
}
