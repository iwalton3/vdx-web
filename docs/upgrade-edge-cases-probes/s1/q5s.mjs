// node q5s.mjs <tree> -- a prop written by SCRIPT in the same task as the connect, before mounted()'s
// microtask: does propsChanged run, and before or after mounted()? One fresh element per shape.
//   setter, setAttribute, setProps: append(el); then the write
//   setterInFlushSync: append(el); flushSync(() => el.v = ...)
//   parentFlushSync: append(host); flushSync(() => host.state.v = ...) - the child is the host's
// setProps is skipped where the tree has none.
import { launch, wait } from './h.mjs';
const PAGE = `
import { defineComponent, html, Component, flushSync } from '/lib/framework.js';
window.errs = []; console.error = (...a) => { window.errs.push(String(a[0]).slice(0, 120)); };
window.log = [];
defineComponent('s-c', class extends Component { static props = { v: 'a' };
  mounted() { this.on = 1; window.log.push('mounted ' + this.props.v); }
  propsChanged(name, v, old) { if (name === 'v') window.log.push((this.on ? '' : 'BEFORE mounted: ') + 'propsChanged ' + old + '->' + v); }
  template() { return html\`<b>\${this.props.v}</b>\`; } });
defineComponent('s-h', class extends Component { state = { v: 'a' };
  template() { return html\`<s-c v="\${this.state.v}"></s-c>\`; } });
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))), 0));
const shapes = {
  setter: () => { const e = document.createElement('s-c'); document.body.append(e); e.v = 'b'; return e; },
  setAttribute: () => { const e = document.createElement('s-c'); document.body.append(e); e.setAttribute('v', 'b'); return e; },
  setProps: () => { const e = document.createElement('s-c'); document.body.append(e); if (!e.setProps) return null; e.setProps({ v: 'b' }); return e; },
  setterInFlushSync: () => { const e = document.createElement('s-c'); document.body.append(e); flushSync(() => { e.v = 'b'; }); return e; },
  parentFlushSync: () => { const h = document.createElement('s-h'); document.body.append(h); flushSync(() => { h.state.v = 'b'; }); return h; },
};
window.go = async () => {
  const r = {};
  for (const [k, f] of Object.entries(shapes)) {
    window.log = []; window.errs = [];
    const e = f(); if (!e) { r[k] = 'n/a'; continue; }
    await settle();
    const c = e.matches('s-c') ? e : e.querySelector('s-c');
    r[k] = { log: window.log.slice(), dom: c.textContent, errs: window.errs.slice() };
    e.remove(); await settle();
  }
  return r;
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(30000).then(() => ({ result: 'TIMEOUT' }))])) })); }
finally { await h.browser.close(); }
