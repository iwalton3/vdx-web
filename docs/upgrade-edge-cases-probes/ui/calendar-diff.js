import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/calendar.js'; import '/ui/form/input-mask.js';
import { frames } from './common.js';
// cl-calendar under x-model and under value= (no write-back): type, page writes, pick a day.
const TPL = {
  xmodel() { return html`<cl-calendar x-model="v"></cl-calendar><button>b</button>`; },
  valueOnly() { return html`<cl-calendar value="${this.state.v}"></cl-calendar><button>b</button>`; },
  range() { return html`<cl-calendar selection-mode="range" x-model="v"></cl-calendar><button>b</button>`; },
};
let n = 0;
async function run(kind) {
  const name = `probe-cal-${++n}`; const log = [];
  defineComponent(name, class extends Component { state = { v: kind === 'range' ? '2026-03-10/2026-03-12' : '2026-03-15' }; template() { return TPL[kind].call(this); } });
  const h = document.createElement(name);
  h.addEventListener('change', e => { if (e.target.tagName === 'CL-CALENDAR') log.push(JSON.stringify(e.detail.value)); });
  h.addEventListener('range-change', e => log.push('range-change ' + JSON.stringify(e.detail)));
  document.body.appendChild(h); await frames(3);
  const cal = h.querySelector('cl-calendar');
  const text = () => { const i = cal.querySelector('input'); return i ? i.value : null; };
  const snap = (label) => ({ label, text: text(), err: (cal.querySelector('.error-text') || {}).textContent || '', selectedDay: (cal.querySelector('.day.selected, .calendar-day.selected, [class*=selected]') || {}).textContent?.trim() || null, state: h.state.v, events: log.splice(0) });
  const steps = [snap('mount')];
  if (kind !== 'range') {
    const inp = cal.querySelector('input'); inp.focus(); inp.select && inp.select();
    await window.pptrType('04052026'); await frames(2); h.querySelector('button').focus(); await frames(3);
    steps.push(snap('typed 04052026 + blur'));
    inp.focus(); await window.pptrType('0607'); await frames(2); steps.push(snap('half-typed 0607 (focused)'));
    h.state.v = '2026-06-01'; await frames(3); steps.push(snap('page writes 2026-06-01'));
    h.state.v = 'garbage'; await frames(3); steps.push(snap('page writes garbage'));
    h.state.v = ''; await frames(3); steps.push(snap('page writes ""'));
  }
  // open the picker and click day 20 (and 22 for range)
  cal.querySelector('.calendar-toggle, .calendar-range-input').click(); await frames(3);
  const day = (d) => [...cal.querySelectorAll('.calendar-day, .day, [class*=day]')].find(x => x.textContent.trim() === String(d) && !/other|outside|disabled/.test(x.className));
  const d20 = day(20); if (d20) { d20.click(); await frames(3); }
  if (kind === 'range') { const d22 = day(22); if (d22) { d22.click(); await frames(3); } }
  steps.push(snap(kind === 'range' ? 'picked 20 then 22' : 'picked day 20'));
  h.remove(); return steps;
}
export default async function () { return { xmodel: await run('xmodel'), valueOnly: await run('valueOnly'), range: await run('range') }; }
