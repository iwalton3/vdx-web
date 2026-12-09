// node q5z.mjs <tree> -- mounted() vs propsChanged when the component is created in a LATER pass of a
// drain: pass 1 commits src.n -> page opens the editor and bumps src2 (pass 2: editor created, src2.n
// committed -> reports) -> page writes the editor's value (pass 3).
import { launch, wait } from './h.mjs';
const PAGE = `
import { defineComponent, html, Component, when, flushSync, nextRender } from '/lib/framework.js';
window.errs = []; console.error = (...a) => { window.errs.push(String(a[0]).slice(0, 120)); };
window.addEventListener('error', e => { window.errs.push('onerror: ' + String(e.message).slice(0, 100)); e.preventDefault(); });
window.log = [];
defineComponent('z-src', class extends Component { static props = { n: 0, ev: '' };
  propsChanged(name) { if (name === 'n' && this.props.n) this.dispatchEvent(new CustomEvent(this.props.ev, { bubbles: true, detail: 'doc' + this.props.n })); }
  template() { return html\`<s>\${this.props.n}</s>\`; } });
defineComponent('z-ed', class extends Component { static props = { value: '' };
  mounted() { this.ed = 1; window.log.push('mounted ' + this.props.value); }
  propsChanged(name, v) { if (name === 'value') window.log.push((this.ed ? '' : 'BEFORE mounted: ') + 'propsChanged ' + v); }
  template() { return html\`<b>\${this.props.value}</b>\`; } });
defineComponent('z-pg', class extends Component { state = { open: false, src: 0, src2: 0, text: 'a' };
  onOne() { this.state.open = true; this.state.src2++; }
  onTwo(e) { this.state.text = e.detail; }
  template() { return html\`<z-src ev="one" n="\${this.state.src}" on-one="onOne"></z-src><z-src ev="two" n="\${this.state.src2}" on-two="onTwo"></z-src>\${when(this.state.open, () => html\`<z-ed value="\${this.state.text}"></z-ed>\`)}\`; } });
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))), 0));
window.go = async () => {
  const r = {};
  for (const how of ['write', 'flushSync']) {
    const pg = document.createElement('z-pg'); document.body.append(pg); await settle(); window.log = []; window.errs = [];
    if (how === 'write') pg.state.src++; else flushSync(() => { pg.state.src++; });
    await settle();
    r[how] = { log: window.log.slice(), errs: window.errs.slice() }; pg.remove(); await settle();
  }
  return r;
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(30000).then(() => ({ result: 'TIMEOUT' }))])) })); }
finally { await h.browser.close(); }
