import '/ui/misc/code-runner.js';
import { frames } from './common.js';
// Upgrading 14: "Reset button and reset() also go back to the first tab (reset('files') keeps the tab)".
// Cases: reset('files'); reset() / button with a page activeFile that names the 2nd file; 3 files, page activeFile=b.css, user opens c.js.
async function one(how, activeFile) {
  const el = document.createElement('cl-code-runner');
  el.files = { 'index.html': '<p>a</p>', 'b.css': 'p{}', 'c.js': '1' };
  if (activeFile) el.activeFile = activeFile;
  document.body.appendChild(el); await frames(4);
  const tabs = () => [...el.querySelectorAll('.cl-tab')];
  const active = () => (el.querySelector('.cl-tab.active .cl-tab-name') || {}).textContent;
  const start = active();
  tabs()[2].click(); await frames(3);
  const ta = el.querySelector('textarea'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
  await window.pptrType(' EDITED'); await frames(3);
  const before = active();
  if (how === 'button') { const btn = [...el.querySelectorAll('cl-button')].find(b => b.getAttribute('label') === 'Reset' || b.label === 'Reset'); (btn.querySelector('button') || btn).click(); }
  else if (how === 'files') el.reset('files'); else el.reset();
  await frames(4);
  const r = { start, before, after: active(), editorText: (el.querySelector('textarea') || {}).value };
  el.remove(); return r;
}
export default async function () {
  return {
    'reset(files)': await one('files'),
    'reset() no activeFile': await one('method'),
    'reset() activeFile=b.css': await one('method', 'b.css'),
    'button activeFile=b.css': await one('button', 'b.css'),
  };
}
