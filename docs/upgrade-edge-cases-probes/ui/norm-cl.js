import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js';
import { frames } from './common.js';
// Edge "A per-keystroke normalizer": trim and "at least 10, else 6" on a cl-input-text under x-model.
const trim = v => String(v ?? '').trim();
const clamp = v => (Number(v) >= 10 ? String(v) : '6');
let n = 0;
async function run(fn, text) {
  const name = `probe-nc-${++n}`;
  defineComponent(name, class extends Component {
    state = { v: '' };
    template() { return html`<cl-input-text x-model="v" on-change="${e => { this.state.v = fn(e.detail.value); }}"></cl-input-text><button>b</button>`; }
  });
  const h = document.createElement(name); document.body.appendChild(h); await frames(3);
  const f = h.querySelector('input'); f.focus();
  const seen = [];
  for (const ch of text) { await window.pptrType(ch); await frames(2); seen.push(f.value); }
  const r = { seen, field: f.value, page: h.state.v }; h.remove(); return r;
}
export default async function () {
  return { trim_a_b: await run(trim, 'a b'), clamp_12: await run(clamp, '12') };
}
