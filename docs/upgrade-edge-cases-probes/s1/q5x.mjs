// node q5.mjs <tree> -- mounted() order. (A) a component created by the write whose commit also hands it a new prop:
// does its propsChanged run before its mounted()? (B) order/ticks of mounted() for parent+child, (C) whenMounted, (D) a hook that opens another branch,
// (E) created then removed in the same task, (F) created inside a flushSync called by a propsChanged of the commit.
import { launch, wait } from './h.mjs';
const PAGE = `
import { defineComponent, html, Component, when, flushSync, nextRender } from '/lib/framework.js';
window.errs = []; console.error = (...a) => { window.errs.push(String(a[0]).slice(0, 120)); };
window.addEventListener('error', e => { window.errs.push('onerror: ' + String(e.message).slice(0, 100)); e.preventDefault(); });
window.log = [];
defineComponent('q5-src', class extends Component { static props = { n: 0 };
  propsChanged(name) { if (name === 'n') this.dispatchEvent(new CustomEvent('loaded', { bubbles: true, detail: 'doc' + this.props.n })); }
  template() { return html\`<s>\${this.props.n}</s>\`; } });
defineComponent('q5-editor', class extends Component { static props = { value: '' };
  mounted() { this.ed = { text: this.props.value }; window.log.push('editor mounted(), value=' + this.props.value); }
  propsChanged(name, v) { if (name !== 'value') return; if (!this.ed) { window.log.push('editor propsChanged(' + v + ') BEFORE mounted()'); this.ed.text = v; } else { this.ed.text = v; window.log.push('editor propsChanged(' + v + ') after mounted()'); } }
  template() { return html\`<b class="ed">\${this.props.value}</b>\`; } });
defineComponent('q5-kid', class extends Component { mounted() { window.log.push('kid mounted'); } template() { return html\`<i>k</i>\`; } });
defineComponent('q5-par', class extends Component { state = { more: false };
  mounted() { window.log.push('par mounted'); if (window.openMore) this.state.more = true; }
  template() { return html\`<q5-kid></q5-kid>\${when(this.state.more, () => html\`<q5-late></q5-late>\`)}\`; } });
defineComponent('q5-late', class extends Component { mounted() { window.log.push('late mounted'); } template() { return html\`<i>late</i>\`; } });
defineComponent('q5-pg', class extends Component {
  state = { open: false, src: 0, text: 'a', par: false, viaSync: false };
  onLoaded(e) { flushSync(() => { this.state.text = e.detail; }); if (this.state.viaSync) flushSync(() => { this.state.open = true; }); }
  template() { return html\`<q5-src n="\${this.state.src}" on-loaded="onLoaded"></q5-src>
    \${when(this.state.open, () => html\`<q5-editor value="\${this.state.text}"></q5-editor>\`)}\${when(this.state.par, () => html\`<q5-par></q5-par>\`)}\`; }
});
const root = document.createElement('q5-pg'); document.body.append(root); window.root = root;
const settle = () => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30))), 0));
const fresh = async () => { root.state.open = false; root.state.par = false; root.state.viaSync = false; window.openMore = false; await settle(); window.log = []; window.errs = []; };
window.go = async () => {
  const r = {};
  // A: one handler opens the editor and bumps the source; the source reports in the commit; the page hands the editor the report
  await fresh(); root.state.open = true; root.state.src++; await settle();
  r.A_opened_and_fed_in_one_task = { log: window.log.slice(), errs: window.errs.slice(), shown: root.querySelector('.ed') && root.querySelector('.ed').textContent, edText: root.querySelector('q5-editor').ed && root.querySelector('q5-editor').ed.text };
  // A2: the same, awaited
  await fresh(); root.state.open = true; root.state.src++; await nextRender();
  r.A2_same_awaited_nextRender = { log: window.log.slice(), errs: window.errs.slice() }; await settle();
  // B: ticks until parent+kid mounted() after a plain write / after flushSync
  for (const how of ['write', 'flushSync']) { await fresh(); let ticks = 0;
    if (how === 'write') root.state.par = true; else flushSync(() => { root.state.par = true; });
    const syncLog = window.log.length;
    while (window.log.length < 2 && ticks < 20) { await Promise.resolve(); ticks++; }
    r['B_' + how] = { ranSynchronously: syncLog, microtaskTurnsUntilBothRan: ticks, order: window.log.slice() }; }
  // D: a mounted() that opens another branch; await nextRender() must see the late one
  await fresh(); window.openMore = true; root.state.par = true; await nextRender();
  r.D_hook_opens_branch_awaited = { order: window.log.slice(), lateInDom: !!root.querySelector('q5-late') }; await settle();
  // E: created and removed in the same task
  await fresh(); root.state.par = true; flushSync(() => {}); root.state.par = false; const t0 = performance.now(); await nextRender();
  r.E_created_then_removed = { log: window.log.slice(), nextRenderResolvedMs: Math.round(performance.now() - t0) }; await settle();
  // F: the editor is created by a flushSync inside a handler the commit called, and the same handler wrote its value just before
  await fresh(); root.state.viaSync = true; root.state.src++; await settle();
  r.F_created_by_flushSync_in_commit = { log: window.log.slice(), errs: window.errs.slice() };
  return r;
};
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try { console.log(JSON.stringify({ tree: h.tree, ...(await Promise.race([h.p.evaluate(() => window.go()), wait(30000).then(() => ({ result: 'TIMEOUT' }))])), console: h.errors }, null, 1)); }
finally { await h.browser.close(); }
