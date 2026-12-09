import '/ui/misc/code-runner.js';
import { frames } from './common.js';
// el.files = new set from script: does the editor show it synchronously, after microtasks, after frames?
export default async function () {
  const el = document.createElement('cl-code-runner'); el.files = { 'index.html': 'OLD' };
  document.body.appendChild(el); await frames(4);
  const read = () => el.querySelector('textarea').value;
  el.files = { 'index.html': 'NEW' };
  const sync = read(); await Promise.resolve(); await Promise.resolve(); const micro = read(); await frames(2);
  const r = { sync, afterMicrotasks: micro, afterFrames: read() }; el.remove(); return r;
}
