import '/ui/panel/splitter.js';
import '/ui/misc/colorpicker.js';
import '/ui/form/calendar.js';
import { frames } from './common.js';
// Imperative creation: append first, then set a prop in the same task (no await).
// Props 1.3 reads once in the constructor: does the late set still apply?
export default async function () {
  const out = {};
  const sp = document.createElement('cl-splitter');
  sp.innerHTML = '<div>a</div><div>b</div>';
  document.body.appendChild(sp); sp.panelsizes = [20, 80];
  await frames(3);
  out.splitter = { stateSizes: sp.state && sp.state.sizes && [...sp.state.sizes], panelWidths: [...sp.querySelectorAll('.splitter-panel, .cl-splitter-panel, [class*=panel]')].map(p => p.style.flexBasis || p.style.width).filter(Boolean) };
  const cp = document.createElement('cl-colorpicker');
  document.body.appendChild(cp); cp.inline = true;
  await frames(3);
  out.colorpicker = { inlinePanelShown: !!cp.querySelector('.color-picker.inline'), triggerShown: !!cp.querySelector('.color-trigger') };
  const ca = document.createElement('cl-calendar');
  document.body.appendChild(ca); ca.inline = true;
  await frames(3);
  out.calendar = { inlinePickerShown: !!ca.querySelector('.calendar-picker.inline'), inputShown: !!ca.querySelector('.calendar-input-wrapper') };
  // Same but setting the prop BEFORE append (control)
  const cp2 = document.createElement('cl-colorpicker'); cp2.inline = true; document.body.appendChild(cp2); await frames(3);
  out.colorpickerSetBeforeAppend = { inlinePanelShown: !!cp2.querySelector('.color-picker.inline') };
  return out;
}
