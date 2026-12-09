import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-mask.js';
import { frames } from './common.js';
// cl-input-mask mask="999-999" required: Backspace from the end until empty, blur; then type a
// partial "98", blur; then an unrelated re-render. Under x-model and value=+on-change.
const T = {
  xmodel() { return html`<cl-input-mask mask="999-999" x-model="v" required="${true}"></cl-input-mask><button>b</button><i>${this.state.other}</i>`; },
  valueChange() { return html`<cl-input-mask mask="999-999" value="${this.state.v}" on-change="${e => { this.state.v = e.detail.value; }}" required="${true}"></cl-input-mask><button>b</button><i>${this.state.other}</i>`; },
};
let n = 0;
async function run(kind) {
  const name = `probe-mke-${++n}`; const log = [];
  defineComponent(name, class extends Component { state = { v: '111-222', other: 0 }; template() { return T[kind].call(this); } });
  const h = document.createElement(name);
  h.addEventListener('change', e => { if (e.target.tagName === 'CL-INPUT-MASK') log.push('change ' + JSON.stringify(e.detail && e.detail.value)); });
  document.body.appendChild(h); await frames(3);
  const m = h.querySelector('cl-input-mask'), inp = m.querySelector('input');
  const snap = (label) => ({ label, text: inp.value, err: [...m.querySelectorAll('small, .error-text, .error-message')].map(e => e.textContent.trim()).filter(Boolean).join('|'), state: h.state.v, events: log.splice(0) });
  const steps = [];
  inp.focus(); const end = inp.value.length; inp.setSelectionRange(end, end);
  for (let i = 0; i < 8; i++) await window.pptrPress('Backspace');
  await frames(2); steps.push(snap('8x Backspace from end'));
  h.querySelector('button').focus(); await frames(4); steps.push(snap('blur when emptied'));
  h.state.other++; await frames(3); steps.push(snap('unrelated re-render'));
  inp.focus(); inp.setSelectionRange(0, 0); await window.pptrType('98'); await frames(2); steps.push(snap('typed partial 98'));
  h.querySelector('button').focus(); await frames(4); steps.push(snap('blur with partial'));
  h.state.other++; await frames(3); steps.push(snap('unrelated re-render after partial'));
  h.state.v = '444-555'; await frames(3); steps.push(snap('page writes 444-555'));
  h.remove(); return steps;
}
export default async function () { return { xmodel: await run('xmodel'), valueChange: await run('valueChange') }; }
