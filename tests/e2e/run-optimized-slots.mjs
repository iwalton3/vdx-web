// node tests/e2e/run-optimized-slots.mjs [path/to/optimize.js]
// The optimized build must show what the source shows: each component of the fixture is driven
// through the same steps as written and as the real tool builds it, on this tree's lib/. No server.
import { createRequire } from 'node:module'; import { spawnSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const HERE = import.meta.dirname, ROOT = path.resolve(HERE, '../..');
const OPT = path.resolve(process.argv[2] || path.join(ROOT, 'tools/optimize.js'));
const SRC = path.join(HERE, 'fixtures/optimized-slots');
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'vdx-optslots-'));
const built = spawnSync(process.execPath, [OPT, '-i', SRC, '-o', out], { encoding: 'utf8' });
if (built.status !== 0) { console.error(built.stdout + built.stderr); process.exit(1); }
const puppeteer = createRequire(import.meta.url)('puppeteer');
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'], executablePath: process.env.VDX_BROWSER || undefined });
async function run(dir) {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', (r) => {
        const u = new URL(r.url());
        if (u.pathname === '/') return r.respond({ contentType: 'text/html', body: '<!doctype html><body>' });
        const f = u.pathname === '/fixture.js' ? path.join(dir, 'a.js') : path.join(ROOT, u.pathname);
        return fs.existsSync(f) ? r.respond({ contentType: 'text/javascript', body: fs.readFileSync(f) }) : r.respond({ status: 404, body: '' });
    });
    await page.goto('http://vdx.test/');
    const seen = await page.evaluate(async () => {
        const { nextRender } = await import('/lib/framework.js');
        await import('/fixture.js');
        const result = {};
        for (const name of ['first', 'second', 'param', 'row', 'list', 'handler', 'otp', 'inplace']) {
            const el = document.body.appendChild(document.createElement('os-' + name));
            await nextRender();
            const input = el.querySelector('input'); if (input) input.value = 'typed';
            const snap = () => el.textContent + [...el.querySelectorAll('input')].map(i => `[${i.value}]`).join('');
            const steps = [snap()];
            const step = async (fn) => { fn(); await nextRender(); steps.push(snap()); };
            await step(() => { el.state.t++; });
            await step(() => { el.state.label = 'L1'; });
            await step(() => { el.state.items = [{ id: 1, name: 'B' }]; });
            await step(() => { el.state.items.push({ id: 2, name: 'c' }); });
            await step(() => { el.state.code = '123456'; });
            await step(() => { el.querySelector('button')?.click(); });
            result[name] = steps.join(' > ');
        }
        return result;
    });
    await page.close();
    return seen;
}
const want = await run(SRC), got = await run(out);
await browser.close(); fs.rmSync(out, { recursive: true, force: true });
let fail = 0;
for (const name of Object.keys(want)) {
    const ok = want[name] === got[name]; if (!ok) fail++;
    console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `\n    source ${want[name]}\n    built  ${got[name]}`}`);
}
console.log(`\n${Object.keys(want).length - fail} of ${Object.keys(want).length} (${OPT})`);
process.exit(fail ? 1 : 0);
