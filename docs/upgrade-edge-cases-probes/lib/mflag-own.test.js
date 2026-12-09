// Does setForceMoveFallback(true) change an app's own el.moveBefore()? Needs a browser with
// Element.prototype.moveBefore (VDX_BROWSER=/usr/bin/google-chrome). Imports the internal module so
// it runs on a tree without the export too.
import { describe, assert } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import { setForceMoveFallback, moveNode } from '/lib/core/dom-move.js';
import { out, frame } from '/probes/rec.js';
const log = [];
class R extends Component { mounted() { log.push('mounted'); } unmounted() { log.push('unmounted'); } template() { return html`<i>r</i>`; } }
defineComponent('mf-row', R);
describe('mflag-own', it => { it('own moveBefore under the forced fallback', async () => {
  const has = typeof Element.prototype.moveBefore === 'function';
  const box = document.createElement('div'); const a = document.createElement('mf-row'); const b = document.createElement('span');
  box.append(a, b); document.body.append(box); await frame(); log.length = 0;
  const R = { hasMoveBefore: has };
  setForceMoveFallback(true);
  try {
    if (has) { box.moveBefore(a, null); await frame(); R.ownMoveBefore = log.splice(0); }
    moveNode(a, box, b); await frame(); R.moveNode = log.splice(0);
  } finally { setForceMoveFallback(false); }
  out('mflagOwn', R); box.remove();
}); });
