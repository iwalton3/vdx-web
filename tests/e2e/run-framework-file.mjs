// node tests/e2e/run-framework-file.mjs [tree] <tests/framework/x.test.js> [--browser path]
// One framework test file, no server (interception from tree, default this checkout):
// fast, and runs a file against another tree (a main checkout) for red-first evidence.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const pos = process.argv.slice(2).filter((a, i, all) => a !== '--browser' && all[i - 1] !== '--browser');
const [tree, file] = pos.length > 1 ? [path.resolve(pos[0]), pos[1]] : [path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), pos[0]]; const bi = process.argv.indexOf('--browser');
if (!file || !fs.statSync(path.join(tree, file), { throwIfNoEntry: false })?.isFile()) { console.error(`no test file: ${path.join(tree, file || '')}`); process.exit(2); }
const puppeteer = createRequire(import.meta.url)('puppeteer');
const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--js-flags=--expose-gc'], executablePath: bi > 0 ? process.argv[bi + 1] : undefined });
const p = await b.newPage();
await p.setRequestInterception(true);
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
p.on('request', r => { const u = new URL(r.url());
  if (u.hostname !== 'vdx.test') return r.respond({ status: 204, body: '' });
  if (u.pathname === '/') return r.respond({ contentType: 'text/html', body: `<!doctype html><meta charset=utf-8><body><script type=module>
    try { const { runner } = await import('/tests/framework/test-runner.js');
      await import('/${file}'); await runner.run(); window.done = runner.results; }
    catch (e) { console.log('Error: ' + e); window.done = { passed: 0, total: 0, failed: 1 }; }</script>` });
  const f = path.join(tree, u.pathname); if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.respond({ contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
  r.respond({ status: 404, body: '' }); });
p.on('console', m => { const t = m.text(); if (process.env.ALL || /✅|❌|FAIL|Error|passed|failed|DBG/i.test(t)) console.log(t); });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://vdx.test/'); await p.waitForFunction('window.done', { timeout: 120000 });
const r = await p.evaluate(() => window.done); console.log(`== ${path.basename(tree)} ${file}: ${r.passed}/${r.total} pass`); await b.close();
process.exit(r.failed ? 1 : 0);
