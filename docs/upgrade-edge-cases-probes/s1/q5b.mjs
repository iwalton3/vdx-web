// node q5b.mjs <tree> -- a real cl-* component in shape A of q5: <cl-code-block> is created by the write whose commit
// also hands it its code (a tab strip reports the tab it showed; the page looks the source up).
import { launch, wait } from './h.mjs';
const PAGE = `
import { defineComponent, html, Component, when } from '/lib/framework.js';
import '/ui/misc/code-block.js';
window.errs = []; window.addEventListener('error', e => { window.errs.push('onerror: ' + String(e.message).slice(0, 100)); });
defineComponent('q5b-tabs', class extends Component { static props = { active: '' };
  propsChanged(name) { if (name === 'active') this.dispatchEvent(new CustomEvent('shown', { bubbles: true, detail: this.props.active })); }
  template() { return html\`<s>\${this.props.active}</s>\`; } });
const SRC = { a: 'const a = 1;', b: 'let source_of_b = 2;' };
defineComponent('q5b-pg', class extends Component {
  state = { tab: '', code: '// nothing loaded', show: false };
  onShown(e) { this.state.code = SRC[e.detail] || ''; }
  template() { return html\`<q5b-tabs active="\${this.state.tab}" on-shown="onShown"></q5b-tabs>
    \${when(this.state.show, () => html\`<cl-code-block id="cb" code="\${this.state.code}" language="js"></cl-code-block>\`)}\`; }
});
const root = document.createElement('q5b-pg'); document.body.append(root);
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 40))), 0));
window.go = async () => {
  root.state.show = true; root.state.tab = 'b';          // one click: open the source panel on tab b
  await settle(); await settle();
  const cb = document.getElementById('cb');
  return { propCode: cb.props.code, pageState: root.state.code, shownText: cb.querySelector('pre, code').textContent.trim(), errs: window.errs };
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(30000).then(() => ({ result: 'TIMEOUT' }))])), console: h.errors })); }
finally { await h.browser.close(); }
