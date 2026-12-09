import { describe } from '/tests/framework/test-runner.js';
import { defineComponent, Component, html } from '/lib/framework.js';
import '/ui/panel/splitter.js';
import { out, frame } from '/probes/rec.js';
const log = [];
class K extends Component { static props = { v: 1 };
  constructor(p) { super(p); log.push('ctor v=' + this.props.v); this.state = { s: this.props.v }; }
  template() { log.push('tpl v=' + this.props.v); return html`<b>${this.state.s}</b>`; } }
defineComponent('conn-k', K);
describe('conn', it => { it('when the constructor and first render run', async () => {
  const el = document.createElement('conn-k'); log.push('before append');
  document.body.appendChild(el); log.push('after append: html=' + JSON.stringify(el.innerHTML));
  el.v = 2; log.push('set v=2'); await Promise.resolve(); log.push('1 microtask: html=' + JSON.stringify(el.innerHTML));
  await frame(); log.push('frame: html=' + JSON.stringify(el.innerHTML));
  const sp = document.createElement('cl-splitter'); document.body.appendChild(sp); const st = JSON.stringify(sp.state && sp.state.sizes || null);
  sp.panelsizes = [20, 80]; await frame(); log.push('splitter state right after append=' + st + ' rendered panels=' + sp.querySelectorAll('[slot],.cl-splitter-panel').length);
  out('conn', log); el.remove(); sp.remove(); }); });
