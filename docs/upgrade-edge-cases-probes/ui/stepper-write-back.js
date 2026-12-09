import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/panel/stepper.js';
import { frames } from './common.js';
// cl-stepper bound three ways; what step shows after each of four nextStep() calls.
const steps = [{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'D' }];
let n = 0;
async function run(kind) {
  const name = `probe-st-${++n}`;
  defineComponent(name, class extends Component {
    state = { s: 0, seen: [] };
    template() {
      if (kind === 'xmodel') return html`<cl-stepper steps="${steps}" x-model="s"></cl-stepper>`;
      if (kind === 'whole') return html`<cl-stepper steps="${steps}" activeIndex="${this.state.s}" on-change="${(e, v) => { this.state.s = v; }}"></cl-stepper>`;
      return html`<cl-stepper steps="${steps}" activeIndex="${this.state.s}" on-change="${(e, v) => { this.state.s = v.step; }}"></cl-stepper>`;
    }
  });
  const h = document.createElement(name); document.body.appendChild(h); await frames(3);
  const st = h.querySelector('cl-stepper');
  const out = [];
  for (let i = 0; i < 4; i++) { st.nextStep(); await frames(3); out.push({ shown: st.state.activeIndex, active: [...st.querySelectorAll('.step-item')].findIndex(x => x.classList.contains('active')), page: JSON.stringify(h.state.s) }); }
  h.remove(); return out;
}
export default async function () { return { xmodel: await run('xmodel'), whole: await run('whole'), step: await run('step') }; }
