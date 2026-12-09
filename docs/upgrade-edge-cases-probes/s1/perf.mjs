// Spike perf load: K tasks per frame, each writing parent state that N child components read as a prop.
//   node perf.mjs <tree> [N] [K list] [layoutRead 0|1]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const tree = path.resolve(process.argv[2]);
const N = +(process.argv[3] || 300);
const KS = (process.argv[4] || '1,5,20').split(',').map(Number);
const LAYOUT = process.argv[5] === '1';
const puppeteer = createRequire(new URL('../../../tests/e2e/package.json', import.meta.url))('puppeteer');
const types = { '.js': 'text/javascript' };

const PAGE = `
import { defineComponent, html, Component, each } from '/lib/framework.js';
window.commits = 0;
class Cell extends Component {
  static props = { v: 0 };
  propsChanged() { window.commits++; ${LAYOUT ? 'window.h = (window.h || 0) + this.getBoundingClientRect().height;' : ''} }
  template() { return html\`<span>\${this.props.v}</span>\`; }
}
defineComponent('t-cell', Cell);
const IDS = Array.from({ length: ${N} }, (_, i) => i);
class T extends Component {
  state = { tick: 0 };
  template() { return html\`\${each(IDS, i => html\`<t-cell v="\${this.state.tick + i}"></t-cell>\`)}\`; }
}
defineComponent('t-all', T);
const root = document.createElement('t-all'); document.body.append(root);
window.run = (K, ms) => new Promise(res => {
  const ch = new MessageChannel(); ch.port1.onmessage = () => { root.state.tick++; };
  const frames = []; const t0 = performance.now(); window.commits = 0; let writes = 0;
  (function f(ts) {
    frames.push(ts);
    if (performance.now() - t0 > ms) { const d = frames.slice(1).map((t, i) => t - frames[i]).sort((a, b) => a - b);
      return res({ frames: frames.length, meanFrame: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2), p95Frame: +d[Math.floor(d.length * .95)].toFixed(2), maxFrame: +d[d.length - 1].toFixed(2), writes, commitsPerWrite: +(window.commits / ${N} / writes).toFixed(3) }); }
    for (let i = 0; i < K; i++) { ch.port2.postMessage(0); writes++; }
    requestAnimationFrame(f);
  })(performance.now());
});
window.ready = true;`;

const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const p = await browser.newPage();
await p.setRequestInterception(true);
p.on('request', req => {
  const u = new URL(req.url());
  if (u.hostname !== 'vdx.test') return req.respond({ status: 204, body: '' });
  if (u.pathname === '/') return req.respond({ status: 200, contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><body><script type=module src="/page.js"></script>' });
  if (u.pathname === '/page.js') return req.respond({ status: 200, contentType: 'text/javascript', body: PAGE });
  const f = path.join(tree, u.pathname);
  if (!fs.existsSync(f)) return req.respond({ status: 404, body: '' });
  req.respond({ status: 200, contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
});
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await p.goto('http://vdx.test/'); await p.waitForFunction('window.ready');
const cdp = await p.target().createCDPSession(); await cdp.send('Performance.enable');
const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
await p.evaluate(() => window.run(1, 500));   // warm-up
const res = {};
for (const K of KS) {
  const a = await metric();
  const r = await p.evaluate((K) => window.run(K, 2000), K);
  const b = await metric();
  res[`K=${K}`] = { ...r, scriptMs: Math.round((b.ScriptDuration - a.ScriptDuration) * 1000), layouts: b.LayoutCount - a.LayoutCount,
    styleRecalcs: b.RecalcStyleCount - a.RecalcStyleCount, layoutMs: Math.round((b.LayoutDuration - a.LayoutDuration) * 1000) };
}
console.log(JSON.stringify({ tree: path.basename(tree), N, LAYOUT, res, errs: errs.slice(0, 3) }));
await browser.close();
