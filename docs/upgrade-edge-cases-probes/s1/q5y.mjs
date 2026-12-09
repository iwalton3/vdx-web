// node q5y.mjs <tree> -- (FS) q5 row A inside a top-level flushSync; (CH) a finite chain where each mounted() reveals
// the next sibling (plain write / flushSync in mounted), N links: all mounted? stop lines? (NE) the same chain nested.
import { launch, wait } from './h.mjs';
const PAGE = `
import { defineComponent, html, Component, when, each, flushSync, reactive } from '/lib/framework.js';
window.errs = []; const oe = console.error; console.error = (...a) => { window.errs.push(String(a[0]).slice(0, 120)); };
window.addEventListener('error', e => { window.errs.push('onerror: ' + String(e.message).slice(0, 100)); e.preventDefault(); });
window.log = [];
defineComponent('y-src', class extends Component { static props = { n: 0 };
  propsChanged(name) { if (name === 'n') this.dispatchEvent(new CustomEvent('loaded', { bubbles: true, detail: 'doc' + this.props.n })); }
  template() { return html\`<s>\${this.props.n}</s>\`; } });
defineComponent('y-ed', class extends Component { static props = { value: '' };
  mounted() { this.ed = 1; window.log.push('mounted ' + this.props.value); }
  propsChanged(name, v) { if (name === 'value') window.log.push((this.ed ? '' : 'BEFORE mounted: ') + 'propsChanged ' + v); }
  template() { return html\`<b>\${this.props.value}</b>\`; } });
defineComponent('y-pg', class extends Component { state = { open: false, src: 0, text: 'a' };
  onLoaded(e) { this.state.text = e.detail; }
  template() { return html\`<y-src n="\${this.state.src}" on-loaded="onLoaded"></y-src>\${when(this.state.open, () => html\`<y-ed value="\${this.state.text}"></y-ed>\`)}\`; } });
const S = reactive({ count: 0, N: 0, sync: false });
window.mountedLinks = 0;
defineComponent('y-link', class extends Component { static props = { i: 0 };
  mounted() { window.mountedLinks++; const i = this.props.i; if (i + 1 < S.N) { if (S.sync) flushSync(() => { S.count = i + 2; }); else S.count = i + 2; } }
  template() { return html\`<u>\${this.props.i}</u>\`; } });
defineComponent('y-list', class extends Component {
  template() { return html\`\${each(Array.from({ length: S.count }, (_, i) => i), i => html\`<y-link i="\${i}"></y-link>\`, i => i)}\`; } });
defineComponent('y-nest', class extends Component { static props = { i: 0 }; state = { more: false };
  mounted() { window.mountedLinks++; if (this.props.i + 1 < S.N) { if (S.sync) flushSync(() => { this.state.more = true; }); else this.state.more = true; } }
  template() { return html\`<u>\${this.props.i}</u>\${when(this.state.more, () => html\`<y-nest i="\${this.props.i + 1}"></y-nest>\`)}\`; } });
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))), 0));
window.go = async () => {
  const r = {};
  const pg = document.createElement('y-pg'); document.body.append(pg); await settle(); window.log = []; window.errs = [];
  flushSync(() => { pg.state.open = true; pg.state.src++; }); await settle();
  r.FS_rowA_in_flushSync = { log: window.log.slice(), errs: window.errs.slice() }; pg.remove(); await settle();
  for (const sync of [false, true]) for (const N of [40, 70, 200]) {
    S.count = 0; S.N = N; S.sync = sync; window.mountedLinks = 0; window.errs = [];
    const l = document.createElement('y-list'); document.body.append(l); await settle();
    S.count = 1; for (let k = 0; k < 20; k++) await settle();
    r['CH_' + (sync ? 'flushSync' : 'write') + '_' + N] = { mounted: window.mountedLinks, inDom: l.querySelectorAll('y-link').length, errs: [...new Set(window.errs)].slice(0, 3), nErrs: window.errs.length };
    l.remove(); await settle();
  }
  for (const sync of [false, true]) for (const N of [30, 60]) {
    S.N = N; S.sync = sync; window.mountedLinks = 0; window.errs = [];
    const l = document.createElement('y-nest'); document.body.append(l); for (let k = 0; k < 20; k++) await settle();
    r['NE_' + (sync ? 'flushSync' : 'write') + '_' + N] = { mounted: window.mountedLinks, inDom: l.querySelectorAll('y-nest').length + 1, errs: [...new Set(window.errs)].slice(0, 3), nErrs: window.errs.length };
    l.remove(); await settle();
  }
  return r;
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(120000).then(() => ({ result: 'TIMEOUT' }))])), console: h.errors.slice(0, 5) })); }
finally { await h.browser.close(); }
