// node q8.mjs <tree> -- a loop whose every round connects a component (the fast path for creations
// vs the stop). Child reports from propsChanged; parent flips its prop and appends a keyed row
// component. Variants: plain write, inside flushSync(), re-emit after a microtask. Safety cap 3000.
import { launch, wait } from './h.mjs';
const PAGE = `
import { defineComponent, html, Component, each, flushSync } from '/lib/framework.js';
window.errs = []; console.error = (...a) => { window.errs.push(String(a[0]).slice(0, 110)); };
const ow = console.warn; console.warn = (...a) => { window.errs.push('warn: ' + String(a[0]).slice(0, 80)); };
window.addEventListener('error', e => { window.errs.push('onerror: ' + String(e.message).slice(0, 100)); e.preventDefault(); });
let calls = 0, mode = 'off';
const CAP = 3000;
defineComponent('q8-row', class extends Component { static props = { i: 0 }; template() { return html\`<i>\${this.props.i}</i>\`; } });
defineComponent('q8-c', class extends Component { static props = { n: 0 };
  propsChanged(name) { if (name !== 'n' || mode === 'off') return; calls++; if (calls > CAP) return;
    const go = () => this.dispatchEvent(new CustomEvent('bump', { bubbles: true }));
    if (mode === 'hop') queueMicrotask(go); else go(); }
  template() { return html\`<s>\${this.props.n}</s>\`; } });
defineComponent('q8-p', class extends Component { state = { n: 0, rows: [] };
  bump() { this.state.n = this.state.n === 1 ? 2 : 1; this.state.rows.push(this.state.rows.length); }
  template() { return html\`<q8-c n="\${this.state.n}" on-bump="bump"></q8-c>\${each(this.state.rows, (i) => html\`<q8-row i="\${i}"></q8-row>\`, (i) => i)}\`; } });
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))), 0));
window.go = async () => {
  const r = {};
  for (const m of ['write', 'flushSync', 'hop']) {
    const p = document.createElement('q8-p'); document.body.append(p); await settle();
    window.errs = []; calls = 0; mode = m; let threw = null;
    const t0 = performance.now();
    if (m === 'flushSync') { try { flushSync(() => { p.state.n = 1; }); } catch (e) { threw = String(e.message).slice(0, 80); } }
    else p.state.n = 1;
    const syncCalls = calls;
    await new Promise(res => setTimeout(res, 0)); const taskMs = Math.round(performance.now() - t0); const callsAtTask = calls;
    await settle(); mode = 'off'; await settle();
    const c = p.querySelector('q8-c');
    r[m] = { syncCalls, callsAtNextTask: callsAtTask, taskMs, callsFinal: calls, threw, state: p.state.n, prop: c.props.n, dom: c.querySelector('s').textContent, rows: p.state.rows.length, rowsInDom: p.querySelectorAll('q8-row').length,
      errs: [...new Set(window.errs)].slice(0, 4), nErrs: window.errs.length };
    p.remove(); await settle();
  }
  return r;
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(60000).then(() => ({ result: 'TIMEOUT' }))])), console: h.errors.slice(0, 3) })); }
finally { await h.browser.close(); }
