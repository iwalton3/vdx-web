import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/textarea.js';
import '/ui/form/input-text.js';
import { frames } from './common.js';
// cl-textarea / cl-input-text inside a native <form>: defaultValue, and form.reset() after typing.
export default async function () {
  defineComponent('probe-form-host', class extends Component {
    state = { t: 'page text', s: 'page input' };
    template() { return html`<form><cl-textarea value="${this.state.t}"></cl-textarea><cl-input-text value="${this.state.s}"></cl-input-text></form>`; }
  });
  const h = document.createElement('probe-form-host'); document.body.appendChild(h); await frames(3);
  const ta = h.querySelector('textarea'), inp = h.querySelector('input');
  const out = { initial: { taValue: ta.value, taDefault: ta.defaultValue, inValue: inp.value, inDefault: inp.defaultValue } };
  ta.focus(); ta.value = 'typed'; ta.dispatchEvent(new Event('input', { bubbles: true }));
  inp.focus(); inp.value = 'typed'; inp.dispatchEvent(new Event('input', { bubbles: true }));
  await frames(2);
  h.querySelector('form').reset(); await frames(2);
  out.afterFormReset = { taValue: ta.value, inValue: inp.value };
  h.remove();
  return out;
}
