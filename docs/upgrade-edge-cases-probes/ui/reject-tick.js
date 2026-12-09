import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/input-number.js'; import '/ui/form/checkbox.js';
import '/ui/form/toggle.js'; import '/ui/form/slider.js';
import { frames } from './common.js';
// Variant: the parent REFUSES A TICK (starts false, listener writes false back).
// Three bindings: x-model + on-change rewrite; value= + on-change rewrite; same + reset('value').
const strip = (v) => String(v).replace(/\d/g, '');
const clamp = (v) => Math.min(Number(v), 10);
const sliderClamp = (v) => Math.min(Number(v), 50);
const T = {
  text: {
    x() { return html`<cl-input-text x-model="v" on-change="${e => { this.state.v = strip(e.detail.value); }}"></cl-input-text><button>b</button>`; },
    v() { return html`<cl-input-text value="${this.state.v}" on-change="${e => { this.state.v = strip(e.detail.value); }}"></cl-input-text><button>b</button>`; },
    r() { return html`<cl-input-text value="${this.state.v}" on-change="${e => { this.state.v = strip(e.detail.value); e.currentTarget.reset && e.currentTarget.reset('value'); }}"></cl-input-text><button>b</button>`; },
  },
  number: {
    x() { return html`<cl-input-number x-model="v" on-change="${e => { this.state.v = clamp(e.detail.value); }}"></cl-input-number><button>b</button>`; },
    v() { return html`<cl-input-number value="${this.state.v}" on-change="${e => { this.state.v = clamp(e.detail.value); }}"></cl-input-number><button>b</button>`; },
    r() { return html`<cl-input-number value="${this.state.v}" on-change="${e => { this.state.v = clamp(e.detail.value); e.currentTarget.reset && e.currentTarget.reset('value'); }}"></cl-input-number><button>b</button>`; },
  },
  checkbox: {
    x() { return html`<cl-checkbox x-model="v" on-change="${e => { this.state.v = false; }}"></cl-checkbox><button>b</button>`; },
    v() { return html`<cl-checkbox checked="${this.state.v}" on-change="${e => { this.state.v = false; }}"></cl-checkbox><button>b</button>`; },
    r() { return html`<cl-checkbox checked="${this.state.v}" on-change="${e => { this.state.v = false; e.currentTarget.reset && e.currentTarget.reset('value'); }}"></cl-checkbox><button>b</button>`; },
  },
  toggle: {
    x() { return html`<cl-toggle x-model="v" on-change="${e => { this.state.v = false; }}"></cl-toggle><button>b</button>`; },
    v() { return html`<cl-toggle checked="${this.state.v}" on-change="${e => { this.state.v = false; }}"></cl-toggle><button>b</button>`; },
    r() { return html`<cl-toggle checked="${this.state.v}" on-change="${e => { this.state.v = false; e.currentTarget.reset && e.currentTarget.reset('checked'); }}"></cl-toggle><button>b</button>`; },
  },
  slider: {
    x() { return html`<cl-slider x-model="v" on-change="${e => { this.state.v = sliderClamp(e.detail.value); }}"></cl-slider><button>b</button>`; },
    v() { return html`<cl-slider value="${this.state.v}" on-change="${e => { this.state.v = sliderClamp(e.detail.value); }}"></cl-slider><button>b</button>`; },
    r() { return html`<cl-slider value="${this.state.v}" on-change="${e => { this.state.v = sliderClamp(e.detail.value); e.currentTarget.reset && e.currentTarget.reset('value'); }}"></cl-slider><button>b</button>`; },
  },
};
const INIT = { text: '', number: 5, checkbox: false, toggle: false, slider: 50 };
let n = 0;
async function run(kind, b) {
  const name = `probe-rjt-${++n}`;
  defineComponent(name, class extends Component { state = { v: INIT[kind] }; template() { return T[kind][b].call(this); } });
  const h = document.createElement(name); document.body.appendChild(h); await frames(3);
  let shown;
  if (kind === 'text' || kind === 'number') {
    const f = h.querySelector('input'); f.focus(); f.select();
    await window.pptrType(kind === 'text' ? 'a1' : '15'); await frames(3);
    const typing = f.value; h.querySelector('button').focus(); await frames(4);
    shown = { whileTyping: typing, afterBlur: f.value };
  } else if (kind === 'checkbox') {
    h.querySelector('label').click(); await frames(4);
    shown = { boxChecked: h.querySelector('input').checked };
  } else if (kind === 'toggle') {
    h.querySelector('[role=switch]').click(); await frames(4);
    shown = { ariaChecked: h.querySelector('[role=switch]').getAttribute('aria-checked') };
  } else {
    const r = h.querySelector('input[type=range]'); r.focus(); await window.pptrPress('End'); await frames(4);
    shown = { rangeValue: r.value, display: (h.querySelector('.value-display') || {}).textContent };
  }
  const res = { ...shown, pageState: h.state.v }; h.remove(); return res;
}
export default async function () {
  const out = {};
  for (const k of Object.keys(T)) for (const b of ['x', 'v', 'r']) out[`${k} ${({ x: 'x-model', v: 'value=+on-change', r: 'value=+on-change+reset' })[b]}`] = await run(k, b);
  return out;
}
