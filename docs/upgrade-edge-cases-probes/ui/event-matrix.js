import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/input-text.js'; import '/ui/form/input-password.js'; import '/ui/form/textarea.js';
import '/ui/form/input-search.js'; import '/ui/form/input-number.js';
import { frames } from './common.js';
// Trusted typing (CDP): type "12", press Enter, then blur by focusing a button.
// Log every change/input event that reaches the page with detail.value, per phase.
const TAGS = ['cl-input-text', 'cl-input-password', 'cl-textarea', 'cl-input-search', 'cl-input-number'];
const TPL = {};
TPL['cl-input-text'] = {
  'uncontrolled'() { return html`<cl-input-text></cl-input-text><button>b</button>`; },
  'value+on-change'() { return html`<cl-input-text value="${this.state.v}" on-change="${(e) => { this.state.v = e.detail.value; }}"></cl-input-text><button>b</button>`; },
  'x-model'() { return html`<cl-input-text x-model="v"></cl-input-text><button>b</button>`; } };
TPL['cl-input-password'] = {
  'uncontrolled'() { return html`<cl-input-password></cl-input-password><button>b</button>`; },
  'value+on-change'() { return html`<cl-input-password value="${this.state.v}" on-change="${(e) => { this.state.v = e.detail.value; }}"></cl-input-password><button>b</button>`; },
  'x-model'() { return html`<cl-input-password x-model="v"></cl-input-password><button>b</button>`; } };
TPL['cl-textarea'] = {
  'uncontrolled'() { return html`<cl-textarea></cl-textarea><button>b</button>`; },
  'value+on-change'() { return html`<cl-textarea value="${this.state.v}" on-change="${(e) => { this.state.v = e.detail.value; }}"></cl-textarea><button>b</button>`; },
  'x-model'() { return html`<cl-textarea x-model="v"></cl-textarea><button>b</button>`; } };
TPL['cl-input-search'] = {
  'uncontrolled'() { return html`<cl-input-search></cl-input-search><button>b</button>`; },
  'value+on-change'() { return html`<cl-input-search value="${this.state.v}" on-change="${(e) => { this.state.v = e.detail.value; }}"></cl-input-search><button>b</button>`; },
  'x-model'() { return html`<cl-input-search x-model="v"></cl-input-search><button>b</button>`; } };
TPL['cl-input-number'] = {
  'uncontrolled'() { return html`<cl-input-number></cl-input-number><button>b</button>`; },
  'value+on-change'() { return html`<cl-input-number value="${this.state.v}" on-change="${(e) => { this.state.v = e.detail.value; }}"></cl-input-number><button>b</button>`; },
  'x-model'() { return html`<cl-input-number x-model="v"></cl-input-number><button>b</button>`; } };
let n = 0;
async function run(tag, binding) {
  const name = `probe-em-${++n}`; const log = []; let phase = 'mount';
  defineComponent(name, class extends Component {
    state = { v: tag === 'cl-input-number' ? 5 : 'x' };
    template() { return TPL[tag][binding].call(this); }
  });
  const h = document.createElement(name);
  const rec = (e) => { if (e.target.tagName.toLowerCase() === tag) log.push(`${phase}:${e.type}=${JSON.stringify(e.detail && 'value' in e.detail ? e.detail.value : '(native)')}`); };
  h.addEventListener('change', rec); h.addEventListener('input', rec);
  document.body.appendChild(h); await frames(3);
  const field = h.querySelector(tag === 'cl-textarea' ? 'textarea' : 'input');
  field.focus(); if (field.select) field.select();
  phase = 'type'; await window.pptrType('12'); await frames(2);
  if (tag !== 'cl-textarea') { phase = 'enter'; await window.pptrPress('Enter'); await frames(2); }
  phase = 'blur'; h.querySelector('button').focus(); await frames(3);
  const res = { events: log.filter(l => !l.includes(':input=')), field: field.value, state: h.state.v };
  h.remove(); return res;
}
export default async function () {
  const out = {};
  for (const tag of TAGS) for (const b of ['uncontrolled', 'value+on-change', 'x-model']) out[`${tag} ${b}`] = await run(tag, b);
  return out;
}
