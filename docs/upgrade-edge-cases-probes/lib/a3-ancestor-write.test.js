import { describe, assert } from '/tests/framework/test-runner.js';
import { Component, defineComponent, flushSync } from '/lib/framework.js';
const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0))); };
describe('a write from an ancestor disconnectedCallback', it => {
  for (const mode of ['mounted', 'pending']) it(mode, async () => {
    const seen = [];
    let child;
    customElements.define('a3-parent-' + mode, class extends HTMLElement { disconnectedCallback() { child.v = 5; } });
    defineComponent('a3-child-' + mode, class extends Component {
      static props = { v: 0 };
      propsChanged(k, v) { seen.push([v, this.isConnected]); }
    });
    const parent = document.createElement('a3-parent-' + mode); child = document.createElement('a3-child-' + mode);
    document.body.append(parent); parent.append(child);
    if (mode === 'mounted') await settle();
    parent.remove();
    await settle();
    const detached = seen.slice();
    document.body.append(child); flushSync(() => {}); await settle(); child.remove();
    console.log('DBG A3 ' + mode + ' ' + JSON.stringify({ detached, all: seen }));
    assert.ok(true);
  });
});
