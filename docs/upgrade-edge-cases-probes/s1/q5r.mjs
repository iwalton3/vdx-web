// node q5r.mjs <tree> -- a REMOUNT: a keyed each() reorder on the fallback path (the row disconnects
// and reconnects, its mounted() queued; reversing [a, b] moves b), whose moved row's prop changes later in the same commit,
// from a handler that commit runs. Logs mounted/unmounted/propsChanged per row, in order.
//   same:  pass 1 reorders and moves src.n; src's handler writes the row's value (pass 2)
//   later: pass 1 moves src.n; its handler reorders and moves src2.n (pass 2); src2's handler
//          writes the row's value (pass 3) - the q5z shape
// On a tree without setForceMoveFallback (1.2) the flag is skipped; Chrome 121 has no moveBefore,
// so 1.2 remounts anyway. `usesMoveBefore` in the output says which path ran.
import { launch, wait } from './h.mjs';
const PAGE = `
import * as F from '/lib/framework.js';
const { defineComponent, html, Component, each, flushSync } = F;
if (F.setForceMoveFallback) F.setForceMoveFallback(true);
window.errs = []; console.error = (...a) => { window.errs.push(String(a[0]).slice(0, 120)); };
window.addEventListener('error', e => { window.errs.push('onerror: ' + String(e.message).slice(0, 100)); e.preventDefault(); });
window.log = [];
defineComponent('r-src', class extends Component { static props = { n: 0, ev: '' };
  propsChanged(name) { if (name === 'n' && this.props.n) this.dispatchEvent(new CustomEvent(this.props.ev, { bubbles: true })); }
  template() { return html\`<s>\${this.props.n}</s>\`; } });
defineComponent('r-row', class extends Component { static props = { k: '', v: '' };
  mounted() { this.on = 1; window.log.push(this.props.k + ' mounted ' + this.props.v); }
  unmounted() { this.on = 0; window.log.push(this.props.k + ' unmounted'); }
  propsChanged(name, v, old) { if (name === 'v') window.log.push(this.props.k + ' ' + (this.on ? '' : 'BEFORE mounted: ') + 'propsChanged ' + old + '->' + v); }
  template() { return html\`<b>\${this.props.v}</b>\`; } });
defineComponent('r-pg', class extends Component { state = { mode: 'same', src: 0, src2: 0, order: ['a', 'b'], v: { a: 'a0', b: 'b0' } };
  reorder() { this.state.order = this.state.order.slice().reverse(); }
  onOne() { if (this.state.mode === 'same') this.state.v.b = 'b1'; else { this.reorder(); this.state.src2++; } }
  onTwo() { this.state.v.b = 'b1'; }
  template() { return html\`<r-src ev="one" n="\${this.state.src}" on-one="onOne"></r-src><r-src ev="two" n="\${this.state.src2}" on-two="onTwo"></r-src>\${each(this.state.order, k => html\`<r-row k="\${k}" v="\${this.state.v[k]}"></r-row>\`, k => k)}\`; } });
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))), 0));
window.go = async () => {
  const r = { usesMoveBefore: F.usesMoveBefore ? F.usesMoveBefore() : 'n/a (no export)' };
  for (const mode of ['same', 'later']) for (const how of ['write', 'flushSync']) {
    const pg = document.createElement('r-pg'); document.body.append(pg); await settle(); pg.state.mode = mode; await settle();
    window.log = []; window.errs = [];
    const go = () => { if (mode === 'same') pg.reorder(); pg.state.src++; };
    if (how === 'write') go(); else flushSync(go);
    await settle();
    const first = window.log.slice();
    pg.state.v.b = 'b2'; await settle();
    r[mode + ' ' + how] = { first, after: window.log.slice(first.length), dom: [...pg.querySelectorAll('r-row')].map(e => e.props.k + '=' + e.textContent).join(' '), errs: window.errs.slice() };
    pg.remove(); await settle();
  }
  return r;
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(30000).then(() => ({ result: 'TIMEOUT' }))])) })); }
finally { await h.browser.close(); }
