import { defineComponent, Component, html, when } from '/lib/framework.js';
import '/ui/panel/splitter.js';
import '/ui/misc/colorpicker.js';
import '/ui/panel/accordion.js';
import '/ui/misc/code-runner.js';
import { frames } from './common.js';
// Read-once props (constructor in 1.3, mounted()/render in 1.2) delivered three ways.
export default async function () {
  const out = {};
  // (a) template, first render; (b) template, created by a later render
  defineComponent('probe-ro-host', class extends Component {
    state = { show: false };
    template() { return html`
      <cl-colorpicker class="a" inline="${true}"></cl-colorpicker>
      <cl-splitter class="a" panelsizes="${[20, 80]}"><div>a</div><div>b</div></cl-splitter>
      ${when(this.state.show, () => html`
        <cl-colorpicker class="b" inline="${true}"></cl-colorpicker>
        <cl-splitter class="b" panelsizes="${[30, 70]}"><div>a</div><div>b</div></cl-splitter>`)}`; }
  });
  const h = document.createElement('probe-ro-host'); document.body.appendChild(h); await frames(3);
  h.state.show = true; await frames(3);
  for (const k of ['a', 'b']) out['template_' + k] = {
    colorpickerInline: !!h.querySelector(`cl-colorpicker.${k} .color-picker.inline`),
    splitterSizes: h.querySelector(`cl-splitter.${k}`).state.sizes && [...h.querySelector(`cl-splitter.${k}`).state.sizes] };
  h.remove();
  // (c) imperative append-then-set: accordion multiple
  const tabs = [{ header: 'A', content: 'a' }, { header: 'B', content: 'b' }, { header: 'C', content: 'c' }];
  const ac = document.createElement('cl-accordion'); ac.tabs = tabs; document.body.appendChild(ac); ac.multiple = true; await frames(3);
  const open = () => [...ac.querySelectorAll('.accordion-header, .accordion-tab, [class*=header]')].length;
  const openContents = () => [...ac.querySelectorAll('.accordion-content, .accordion-body, [class*=content]')].map(e => e.textContent.trim()).filter(Boolean);
  out.accordionAppendThenMultiple = { initialOpen: openContents() };
  const hdrs = [...ac.querySelectorAll('.accordion-header')]; if (hdrs[1]) { hdrs[1].click(); await frames(2); }
  out.accordionAppendThenMultiple.afterClickB = openContents();
  ac.remove();
  // (d) code-runner persistKey set after append
  localStorage.setItem('probe-pk', JSON.stringify({ files: { 'index.html': 'SAVED' }, active: 'index.html' }));
  const cr = document.createElement('cl-code-runner'); cr.files = { 'index.html': 'ORIG' }; document.body.appendChild(cr); cr.persistKey = 'probe-pk'; await frames(4);
  out.codeRunnerPersistAfterAppend = { editor: (cr.querySelector('textarea') || {}).value };
  cr.remove(); localStorage.removeItem('probe-pk');
  return out;
}
