// node run.mjs <tree> <probe.test.js>  - serves <tree> at /, this dir at /probes/
// (adapted from tests/e2e/run-framework-file.mjs, which only serves files inside the tree)
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const [tree, file] = [path.resolve(process.argv[2]), process.argv[3]];
const here = path.dirname(fileURLToPath(import.meta.url));
const puppeteer = createRequire(new URL('../../../tests/e2e/package.json', import.meta.url))('puppeteer');
const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], executablePath: process.env.VDX_BROWSER });
const p = await b.newPage();
await p.setRequestInterception(true);
const types = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json' };
p.on('request', r => { const u = new URL(r.url());
  if (u.hostname !== 'vdx.test') return r.respond({ status: 204, body: '' });
  if (u.pathname === '/') return r.respond({ contentType: 'text/html', body: `<!doctype html><meta charset=utf-8><body><script type=module>
    import { runner } from '/tests/framework/test-runner.js'; await import('/probes/${path.basename(file)}');
    await runner.run(); window.done = runner.results;</script>` });
  const f = u.pathname.startsWith('/probes/') ? path.join(here, u.pathname.slice(8)) : path.join(tree, u.pathname);
  if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.respond({ contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
  r.respond({ status: 404, body: '' }); });
p.on('console', m => { const t = m.text(); if (process.env.ALL || /✅|❌|FAIL|Error|passed|failed|DBG|warn/i.test(t)) console.log(t); });
p.on('pageerror', e => console.log('PAGEERROR', e.message));
await p.goto('http://vdx.test/'); await p.waitForFunction('window.done', { timeout: 120000 });
const r = await p.evaluate(() => window.done); console.log(`== ${path.basename(tree)} ${file}: ${r.passed}/${r.total} pass`); await b.close();
process.exit(r.failed ? 1 : 0);
