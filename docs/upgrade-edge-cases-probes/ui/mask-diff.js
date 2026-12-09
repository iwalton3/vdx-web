import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-mask.js';
import { frames } from './common.js';
// cl-input-mask mask="999-999": trusted typing, page writes, partial + blur, unrelated re-render.
const TPL = {
  xmodel() { return html`<cl-input-mask mask="999-999" x-model="v" required="${true}"></cl-input-mask><button>b</button><i>${this.state.other}</i>`; },
  valueChange() { return html`<cl-input-mask mask="999-999" value="${this.state.v}" on-change="${e => { this.state.v = e.detail.value; }}" required="${true}"></cl-input-mask><button>b</button><i>${this.state.other}</i>`; },
  unmask() { return html`<cl-input-mask mask="999-999" unmask="${true}" x-model="v"></cl-input-mask><button>b</button><i>${this.state.other}</i>`; },
};
let n = 0;
async function run(kind) {
  const name = `probe-mask-${++n}`; const log = [];
  defineComponent(name, class extends Component { state = { v: '111-222', other: 0 }; template() { return TPL[kind].call(this); } });
  const h = document.createElement(name);
  h.addEventListener('change', e => { if (e.target.tagName === 'CL-INPUT-MASK') log.push('change ' + JSON.stringify(e.detail && e.detail.value)); });
  h.addEventListener('input', e => { if (e.target.tagName === 'CL-INPUT-MASK' && e.detail) log.push('input ' + JSON.stringify(e.detail.value)); });
  document.body.appendChild(h); await frames(3);
  const m = h.querySelector('cl-input-mask'), inp = m.querySelector('input');
  const snap = (label) => ({ label, text: inp.value, err: (m.querySelector('.error-text, .cl-error, small') || {}).textContent?.trim() || '', state: h.state.v, events: log.splice(0) });
  const steps = [snap('mount')];
  inp.focus(); inp.setSelectionRange(0, inp.value.length);
  await window.pptrPress('Backspace'); await frames(2); steps.push(snap('select-all + Backspace'));
  inp.setSelectionRange(0, 0); await window.pptrType('123456'); await frames(2); steps.push(snap('typed 123456'));
  h.state.other++; await frames(2); steps.push(snap('unrelated re-render'));
  h.state.v = kind === 'unmask' ? '654321' : '654-321'; await frames(3); steps.push(snap('page writes 654321'));
  inp.focus(); inp.setSelectionRange(0, inp.value.length); await window.pptrPress('Backspace'); inp.setSelectionRange(0, 0); await window.pptrType('98'); await frames(2);
  steps.push(snap('cleared, typed partial 98'));
  h.querySelector('button').focus(); await frames(3); steps.push(snap('blur with partial'));
  h.state.other++; await frames(2); steps.push(snap('unrelated re-render after partial'));
  h.state.v = ''; await frames(3); steps.push(snap('page writes ""'));
  h.remove(); return steps;
}
export default async function () { return { xmodel: await run('xmodel'), valueChange: await run('valueChange'), unmask: await run('unmask') }; }
