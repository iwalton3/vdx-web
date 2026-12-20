// node run.mjs <tree> <probe.js>
// Serves /probe/* from this directory and everything else from <tree>, loads the
// probe module, and prints window.done (the probe's measured results) as JSON.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const [treeArg, probe] = process.argv.slice(2);
const tree = path.resolve(treeArg);
const puppeteer = createRequire(new URL('../../../tests/e2e/package.json', import.meta.url))('puppeteer');
const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage();
await p.setRequestInterception(true);
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
p.on('request', r => { const u = new URL(r.url());
  if (u.hostname !== 'vdx.test') return r.respond({ status: 204, body: '' });
  if (u.pathname === '/') return r.respond({ contentType: 'text/html', body: `<!doctype html><meta charset=utf-8><body><script type=module>
    try { const m = await import('/probe/${probe}'); window.done = await m.default(); } catch (e) { window.done = { error: String(e && e.stack || e) }; }</script>` });
  const f = u.pathname.startsWith('/probe/') ? path.join(here, u.pathname.slice(7)) : path.join(tree, u.pathname);
  if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.respond({ contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
  r.respond({ status: 404, body: '' }); });
await p.exposeFunction('pptrType', async (s, delay = 0) => { await p.keyboard.type(s, { delay }); });
await p.exposeFunction('pptrPress', async (k) => { await p.keyboard.press(k); });
p.on('console', m => { if (process.env.ALL) console.log('  console:', m.text()); });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://vdx.test/'); await p.waitForFunction('window.done', { timeout: 60000 });
const r = await p.evaluate(() => window.done);
console.log(`== ${path.basename(tree)} ${probe}`); console.log(JSON.stringify(r, null, 1));
await b.close();
