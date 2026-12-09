import '/ui/misc/code-runner.js';
import { frames } from './common.js';
// User opens the second tab and clicks the Reset button / page calls el.reset(). Which tab is open after?
export default async function () {
  const out = {};
  for (const how of ['button', 'method']) {
    const el = document.createElement('cl-code-runner');
    el.files = { 'index.html': '<p>a</p>', 'style.css': 'p{}' };
    document.body.appendChild(el); await frames(4);
    const tabs = () => [...el.querySelectorAll('.cl-tab')];
    const active = () => (el.querySelector('.cl-tab.active .cl-tab-name') || {}).textContent;
    tabs()[1].click(); await frames(3);
    const ta = el.querySelector('textarea'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    await window.pptrType(' EDITED'); await frames(3);
    const before = active(), beforeText = ta.value;
    if (how === 'button') {
      const btn = [...el.querySelectorAll('cl-button')].find(b => b.getAttribute('label') === 'Reset' || b.label === 'Reset');
      (btn.querySelector('button') || btn).click();
    } else el.reset();
    await frames(4);
    out[how] = { before, beforeText, after: active(), editorText: (el.querySelector('textarea') || {}).value };
    el.remove();
  }
  return out;
}
