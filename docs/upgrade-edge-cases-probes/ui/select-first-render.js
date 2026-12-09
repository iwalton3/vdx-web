import { defineComponent, Component, html } from '/lib/framework.js';
import { frames } from './common.js';
// A bound <select>: what shows at first render - a value no option matches, a matching value,
// and '' / null / undefined / false, with an option marked `selected` or a value="" option not first.
let n = 0;
async function run(kind, initial) {
  const name = `probe-sn-${++n}`;
  defineComponent(name, class extends Component {
    state = { v: initial };
    template() {
      if (kind === 'xmodel') return html`<select x-model="v"><option value="a">A</option><option value="b">B</option></select>`;
      if (kind === 'selected') return html`<select value="${this.state.v}"><option value="a">A</option><option value="b" selected>B</option></select>`;
      if (kind === 'emptyopt') return html`<select value="${this.state.v}"><option value="a">A</option><option value="">None</option></select>`;
      return html`<select value="${this.state.v}"><option value="a">A</option><option value="b">B</option></select>`;
    }
  });
  const h = document.createElement(name); document.body.appendChild(h); await frames(3);
  const s = h.querySelector('select');
  const r = { selectedIndex: s.selectedIndex, value: s.value, state: h.state.v }; h.remove(); return r;
}
export default async function () {
  return {
    value_nomatch: await run('value', 'zzz'), xmodel_nomatch: await run('xmodel', 'zzz'),
    value_nomatch_selectedB: await run('selected', 'zzz'),
    value_match_b: await run('value', 'b'), value_match_a_selectedB: await run('selected', 'a'),
    empty_selectedB: await run('selected', ''), null_selectedB: await run('selected', null),
    undefined_selectedB: await run('selected', undefined), false_selectedB: await run('selected', false),
    empty_emptyOptSecond: await run('emptyopt', ''), null_emptyOptSecond: await run('emptyopt', null),
  };
}
