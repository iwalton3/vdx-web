// node tests/bench-typing/split.mjs [rows=10000] [rowkind=li|comp] [cpu=1]
// One list render at a time, split: JavaScript (the write + flushSync) against the frame after it (style, layout, paint).
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const tree = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const puppeteer = createRequire(path.join(tree, 'tests/e2e/package.json'))('puppeteer');
const types = { '.js': 'text/javascript', '.html': 'text/html' };
const [rows = '10000', rowkind = 'li', cpu = '1'] = process.argv.slice(2);
const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setRequestInterception(true);
p.on('request', r => { const u = new URL(r.url()); const f = path.join(tree, u.pathname); if (u.hostname === 'vdx.test' && fs.existsSync(f) && fs.statSync(f).isFile()) return r.respond({ contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) }); r.respond({ status: 404, body: '' }); });
p.on('pageerror', e => console.log('ERR', e.message));
await p.goto(`http://vdx.test/tests/bench-typing/index.html?variant=one&rows=${rows}&rowkind=${rowkind}&lib=/lib/`);
await p.waitForFunction(`window.ready && document.querySelectorAll('li').length === ${rows}`, { timeout: 120000 });
if (+cpu > 1) { const c = await p.target().createCDPSession(); await c.send('Emulation.setCPUThrottlingRate', { rate: +cpu }); }
const step = (q) => p.evaluate((q) => new Promise(res => { const el = document.querySelector('bench-one'); requestAnimationFrame(() => { const t0 = performance.now(); el.state.q = q; M.flushSync(() => {}); const t1 = performance.now(); requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => res({ q, li: document.querySelectorAll('li').length, js: Math.round(t1 - t0), frame: Math.round(performance.now() - t1) }); c.port2.postMessage(0); }); }); }), q);
for (const q of ['k', 'ka', 'k', '', 'n', 'ne', 'n', '', 'k', '']) console.log(JSON.stringify(await step(q)));
await b.close();
