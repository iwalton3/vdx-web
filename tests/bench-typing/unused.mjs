// node tests/bench-typing/unused.mjs <rowkind=li|comp> <rounds> name=libroot...
// The feature unused: JavaScript time of 30 list renders (write + flushSync) with lib/ served from
// each root in turn, one page load per root per round. Roots: a checkout or `git archive` of a commit.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const tree = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const puppeteer = createRequire(path.join(tree, 'tests/e2e/package.json'))('puppeteer');
const types = { '.js': 'text/javascript', '.html': 'text/html' };
const [rowkind = 'li', rounds = '7', ...arms] = process.argv.slice(2);
const roots = Object.fromEntries(arms.map(a => a.split('=')));
const one = async (name) => {
    const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
    const p = await b.newPage(); await p.setRequestInterception(true);
    p.on('request', r => { const u = new URL(r.url()); const f = u.pathname.startsWith('/arm/') ? path.join(roots[name], u.pathname.slice(5)) : path.join(tree, u.pathname); if (u.hostname === 'vdx.test' && fs.existsSync(f) && fs.statSync(f).isFile()) return r.respond({ contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) }); r.respond({ status: 404, body: '' }); });
    await p.goto(`http://vdx.test/tests/bench-typing/index.html?variant=one&rows=10000&rowkind=${rowkind}&lib=/arm/lib/`);
    await p.waitForFunction(`window.ready && document.querySelectorAll('li').length === 10000`, { timeout: 120000 });
    const ms = await p.evaluate(async () => { const el = document.querySelector('bench-one'); let sum = 0;
        for (let rep = 0; rep < 3; rep++) for (const q of ['k', 'ka', 'k', '', 'n', 'ne', 'n', '', 'r', '']) { await new Promise(r => setTimeout(r, 30)); const t0 = performance.now(); el.state.q = q; M.flushSync(() => {}); sum += performance.now() - t0; }
        return sum; });
    await b.close(); return ms;
};
const out = Object.fromEntries(Object.keys(roots).map(n => [n, []]));
for (let i = 0; i < +rounds; i++) for (const n of Object.keys(roots)) out[n].push(await one(n));
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length, med = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const base = Object.keys(roots)[0];
console.log(`${rowkind}: JS ms for 30 list renders, ${rounds} rounds (load ${fs.readFileSync('/proc/loadavg', 'utf8').trim()})`);
for (const n of Object.keys(roots)) {
    const paired = out[n].map((v, i) => v / out[base][i] - 1);
    console.log(`  ${n.padEnd(8)} mean ${Math.round(mean(out[n]))} median ${Math.round(med(out[n]))} | against ${base}, round by round: mean ${(mean(paired) * 100).toFixed(1)}%, slower in ${paired.filter(x => x > 0).length} of ${paired.length} | ${out[n].map(Math.round).join(' ')}`);
}
