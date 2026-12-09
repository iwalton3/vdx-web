import '/ui/form/checkbox.js';
import { frames } from './common.js';
// Rendered tick for every combination of binary x value x checkboxValue x checked (props set
// from script before append). Reports the cells only; diff the two trees.
export default async function () {
  const out = {};
  const values = [null, undefined, true, false, '', 'a', 'b', 0, 1];
  for (const binary of [true, false]) for (const value of values) for (const cbv of ['', 'a']) for (const checked of [false, true]) {
    const el = document.createElement('cl-checkbox');
    el.binary = binary; if (value !== undefined) el.value = value; el.checkboxValue = cbv; el.checked = checked;
    document.body.appendChild(el); await frames(1);
    out[`binary=${binary} value=${JSON.stringify(value) ?? 'undef'} cbv=${JSON.stringify(cbv)} checked=${checked}`] = el.querySelector('input').checked;
    el.remove();
  }
  return out;
}
