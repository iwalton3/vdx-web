import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/overlay/dialog.js';
import { frames } from './common.js';
export default async function () {
  const out = {};
  // 1) Static HTML, as the 1.2 example did
  const w = document.createElement('div');
  w.innerHTML = '<cl-dialog header="D" style="width: 321px"><p>x</p></cl-dialog>';
  document.body.appendChild(w); const d = w.firstElementChild; await frames();
  d.visible = true; await frames();
  const box = d.querySelector('.cl-dialog');
  out.staticHtml = { boxInlineWidth: box && box.style.width, boxRenderedWidth: box && Math.round(box.getBoundingClientRect().width), hostStyle: d.getAttribute('style'), propStyle: d.props && d.props.style };
  d.visible = false; await frames(); w.remove();
  // 2) Inside a component template, as ui/example-components.js did in 1.2
  defineComponent('probe-dlg-host', class extends Component {
    template() { return html`<cl-dialog visible="${true}" header="T" style="width: 333px;"><p>y</p></cl-dialog>`; }
  });
  const h = document.createElement('probe-dlg-host'); document.body.appendChild(h); await frames(4);
  const d2 = h.querySelector('cl-dialog'); const b2 = d2.querySelector('.cl-dialog');
  out.template = { boxInlineWidth: b2 && b2.style.width, boxRenderedWidth: b2 && Math.round(b2.getBoundingClientRect().width), hostStyle: d2.getAttribute('style') };
  h.remove(); document.body.style.overflow = '';
  // positive control: dialog-style (exists on 1.3 only) must show a width
  const w3 = document.createElement('div'); w3.innerHTML = '<cl-dialog header="C" dialog-style="width: 345px"><p>z</p></cl-dialog>';
  document.body.appendChild(w3); await frames(); w3.firstElementChild.visible = true; await frames();
  const b3 = w3.querySelector('.cl-dialog'); out.controlDialogStyle = { boxInlineWidth: b3 && b3.style.width, boxRenderedWidth: b3 && Math.round(b3.getBoundingClientRect().width) };
  w3.firstElementChild.visible = false; await frames(); w3.remove(); document.body.style.overflow = '';
  return out;
}
