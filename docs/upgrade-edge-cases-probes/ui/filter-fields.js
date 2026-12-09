import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/textarea.js'; import '/ui/form/input-password.js';
import '/ui/form/input-search.js';
import { frames } from './common.js';
// Upgrading 1 last bullet: "A parent filters a cl-* text field in its change listener; with
// value= + on-change, also call reset('value')". Strip digits; type "a1" (trusted keys). Every text field.
const strip = (v) => String(v ?? '').replace(/\d/g, '');
const TAGS = ['cl-input-text', 'cl-textarea', 'cl-input-password', 'cl-input-search'];
let n = 0;
async function run(tag, b) {
  const name = `probe-ff-${++n}`;
  const tpl = {
    x: (t) => html`<div>${t === 'cl-input-text' ? html`<cl-input-text x-model="v" on-change="${e => { t.__h.state.v = strip(e.detail.value); }}"></cl-input-text>` : ''}</div>`,
  };
  defineComponent(name, class extends Component {
    state = { v: '' };
    template() {
      const on = (e) => { this.state.v = strip(e.detail.value); if (b === 'r' && e.currentTarget.reset) e.currentTarget.reset('value'); };
      if (tag === 'cl-input-text') return b === 'x' ? html`<cl-input-text x-model="v" on-change="${on}"></cl-input-text><button>b</button>` : html`<cl-input-text value="${this.state.v}" on-change="${on}"></cl-input-text><button>b</button>`;
      if (tag === 'cl-textarea') return b === 'x' ? html`<cl-textarea x-model="v" on-change="${on}"></cl-textarea><button>b</button>` : html`<cl-textarea value="${this.state.v}" on-change="${on}"></cl-textarea><button>b</button>`;
      if (tag === 'cl-input-password') return b === 'x' ? html`<cl-input-password x-model="v" on-change="${on}"></cl-input-password><button>b</button>` : html`<cl-input-password value="${this.state.v}" on-change="${on}"></cl-input-password><button>b</button>`;
      return b === 'x' ? html`<cl-input-search x-model="v" on-change="${on}"></cl-input-search><button>b</button>` : html`<cl-input-search value="${this.state.v}" on-change="${on}"></cl-input-search><button>b</button>`;
    }
  });
  const h = document.createElement(name); document.body.appendChild(h); await frames(3);
  const f = h.querySelector('input,textarea'); f.focus();
  await window.pptrType('a1', 30); await frames(3);
  const whileTyping = f.value; h.querySelector('button').focus(); await frames(4);
  const r = { whileTyping, afterBlur: f.value, pageState: h.state.v }; h.remove(); return r;
}
export default async function () {
  const out = {};
  for (const t of TAGS) for (const b of ['x', 'v', 'r']) out[`${t} ${({ x: 'x-model', v: 'value=+on-change', r: 'value=+on-change+reset' })[b]}`] = await run(t, b);
  return out;
}
