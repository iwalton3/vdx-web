// node perf-create.mjs <tree> [rowsPerFrame] [readInMounted 0|1] -- creation-heavy renders: each frame one write
// appends R keyed row components and resizes an existing wrapper; rows may read layout in mounted(). 90 frames.
import { launch, wait } from './h.mjs';
const R = +(process.argv[3] || 20), READ = process.argv[4] !== '0';
const PAGE = `
import { defineComponent, html, Component, each } from '/lib/framework.js';
defineComponent('pc-row', class extends Component { static props = { i: 0 };
  mounted() { if (${READ}) this.w = this.offsetWidth; }
  template() { return html\`<i>\${this.props.i}</i>\`; } });
defineComponent('pc-list', class extends Component { state = { rows: [], w: 100 };
  template() { return html\`<div class="wrap" style="width:\${this.state.w}px">\${each(this.state.rows, (i) => html\`<pc-row style="display:block" i="\${i}"></pc-row>\`, (i) => i)}</div>\`; } });
const l = document.createElement('pc-list'); document.body.append(l); window.l = l;
window.run = (frames) => new Promise(res => { let f = 0, next = 0; const t0 = performance.now();
  const tick = () => { if (f++ >= frames) return res(Math.round(performance.now() - t0));
    const add = []; for (let k = 0; k < ${R}; k++) add.push(next++);
    let rows = l.state.rows.concat(add); if (rows.length > 400) rows = rows.slice(rows.length - 400);
    l.state.rows = rows; l.state.w = 100 + (f % 50); requestAnimationFrame(tick); };
  requestAnimationFrame(tick); });
requestAnimationFrame(() => { window.ready = true; });`;
const h = await launch(process.argv[2], PAGE);
try {
  const m0 = await h.p.metrics(); const ms = await h.p.evaluate(() => window.run(90)); const m1 = await h.p.metrics();
  const d = (k) => +(m1[k] - m0[k]).toFixed(3);
  console.log(`${h.tree} R=${R} read=${READ ? 1 : 0}: ${ms}ms/90fr layouts=${d('LayoutCount')} layoutDur=${d('LayoutDuration')}s recalc=${d('RecalcStyleCount')} script=${d('ScriptDuration')}s`);
} finally { await h.browser.close(); }
