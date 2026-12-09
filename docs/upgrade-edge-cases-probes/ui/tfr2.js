import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/textarea.js'; import '/ui/form/input-text.js';
import { frames } from './common.js';
// Attack the form.reset sentence: value= binding too; an unrelated re-render; a different page write; cl-input-text "already" (1.2 too).
export default async function () {
  const out = {};
  for (const b of ['x', 'v']) for (const tag of ['cl-textarea', 'cl-input-text']) {
    const name = `tfr2-${b}-${tag}`;
    defineComponent(name, class extends Component {
      state = { t: 'page text', other: 0 };
      template() {
        const on = (e) => { this.state.t = e.detail.value; };
        const f = tag === 'cl-textarea'
          ? (b === 'x' ? html`<cl-textarea x-model="t"></cl-textarea>` : html`<cl-textarea value="${this.state.t}" on-change="${on}"></cl-textarea>`)
          : (b === 'x' ? html`<cl-input-text x-model="t"></cl-input-text>` : html`<cl-input-text value="${this.state.t}" on-change="${on}"></cl-input-text>`);
        return html`<form>${f}<span>${this.state.other}</span></form>`;
      }
    });
    const h = document.createElement(name); document.body.appendChild(h); await frames(3);
    const fld = h.querySelector('textarea,input'), cl = h.querySelector(tag);
    const events = []; cl.addEventListener('change', e => events.push(e.detail && e.detail.value));
    const r = {};
    h.querySelector('form').reset(); await frames(2);
    r.afterFormReset = { field: fld.value, page: h.state.t };
    h.state.other++; await frames(2); r.afterUnrelatedRender = fld.value;
    h.state.t = 'page text'; await frames(2); r.afterSameWrite = fld.value;
    if (cl.reset) { cl.reset('value'); await frames(2); r.afterResetValue = fld.value; } else r.afterResetValue = 'no reset()';
    h.state.t = 'other'; await frames(2); r.afterDifferentWrite = fld.value;
    r.events = events;
    out[`${tag} ${b === 'x' ? 'x-model' : 'value=+on-change'}`] = r; h.remove();
  }
  return out;
}
