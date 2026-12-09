import '/ui/misc/colorpicker.js';
import '/ui/form/calendar.js';
import { frames } from './common.js';
// A connected, rendered cl-colorpicker / cl-calendar switched to `inline` later in its life
// (the 1.2-history line in upgrade-edge-cases.md, "switching it while connected").
// set-after-append.js measures a set in the append's own task; this one waits for the first render.
const look = {
  'cl-colorpicker': el => ({ inlinePanelShown: !!el.querySelector('.color-picker.inline'), triggerShown: !!el.querySelector('.color-trigger') }),
  'cl-calendar': el => ({ inlinePickerShown: !!el.querySelector('.calendar-picker.inline'), inputShown: !!el.querySelector('.calendar-input-wrapper') }),
};
export default async function () {
  const out = {};
  for (const tag of Object.keys(look)) for (const how of ['prop', 'attr']) {
    const el = document.createElement(tag); document.body.appendChild(el); await frames(3);
    const before = look[tag](el);
    if (how === 'prop') el.inline = true; else el.setAttribute('inline', '');
    await frames(3);
    const on = look[tag](el);
    if (how === 'prop') el.inline = false; else el.removeAttribute('inline');
    await frames(3);
    out[`${tag} ${how}`] = { before, on, off: look[tag](el) };
    el.remove();
  }
  return out;
}
