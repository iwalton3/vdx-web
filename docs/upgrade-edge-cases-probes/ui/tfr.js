import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/form/textarea.js';
import { frames } from './common.js';
// After a native form.reset() empties cl-textarea: does reset('value') or a page write bring it back?
export default async function () {
  defineComponent('tfr-host', class extends Component {
    state = { t: 'page text' };
    template() { return html`<form><cl-textarea x-model="t"></cl-textarea></form>`; }
  });
  const h = document.createElement('tfr-host'); document.body.appendChild(h); await frames(3);
  const ta = h.querySelector('textarea'), cl = h.querySelector('cl-textarea');
  const out = {};
  h.querySelector('form').reset(); await frames(2);
  out.afterFormReset = { field: ta.value, page: h.state.t, comp: cl.state.value };
  h.state.t = 'page text'; await frames(2); out.afterSameWrite = ta.value;
  if (cl.reset) { cl.reset('value'); await frames(2); out.afterResetValue = ta.value; } else out.afterResetValue = 'no reset()';
  h.remove();
  return out;
}
