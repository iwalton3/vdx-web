import '/ui/form/code-editor.js';
import '/ui/form/otp.js';
import '/ui/form/input-mask.js';
import '/ui/form/input-text.js';
import '/ui/form/textarea.js';
import { frames } from './common.js';
// el.value = x from script: does the component's inner DOM show x synchronously
// (inside the write), after a microtask, or only after a frame?
export default async function () {
  const cases = {
    'cl-code-editor': [{}, 'NEW', el => el.querySelector('textarea').value],
    'cl-otp': [{ length: 4 }, '1234', el => [...el.querySelectorAll('input')].map(i => i.value).join('')],
    'cl-input-mask': [{ mask: '999' }, '123', el => el.querySelector('input').value],
    'cl-input-text': [{}, 'NEW', el => el.querySelector('input').value],
    'cl-textarea': [{}, 'NEW', el => el.querySelector('textarea').value],
  };
  const out = {};
  for (const [tag, [props, v, read]] of Object.entries(cases)) {
    const el = document.createElement(tag); Object.assign(el, props); document.body.appendChild(el); await frames(3);
    el.value = v;
    const sync = read(el); await Promise.resolve(); await Promise.resolve(); const micro = read(el);
    await frames(2); const frame = read(el);
    out[tag] = { sync, afterMicrotasks: micro, afterFrames: frame };
    el.remove();
  }
  return out;
}
