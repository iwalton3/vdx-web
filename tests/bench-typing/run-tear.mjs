// node tests/bench-typing/run-tear.mjs [--pin tree] [--cells 3000] [--spans 30] [--cpu 4] [--delay 150] [--upper 1] cfg...
// cfg: pin:base | base | f (tear.js)     Types "hello world" on a schedule (not awaited) into a one-way field
// whose text is bound into --cells components, and reports every value the field showed.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), tree = path.resolve(here, '../..');
const argv = process.argv.slice(2);
const opt = (name, d) => { const i = argv.indexOf('--' + name); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const pin = opt('pin', '/working/vdx-web'), cells = opt('cells', '3000'), spans = opt('spans', '30'), cpu = Number(opt('cpu', 4)), delay = Number(opt('delay', 150)), upper = opt('upper', '0'), depth = opt('depth', '0'), settleMs = Number(opt('settle', 120000));
const TEXT = opt('text', 'hello');
const cfgs = argv.length ? argv : ['base', 'f'];
const puppeteer = createRequire(path.join(tree, 'tests/e2e/package.json'))('puppeteer');
const types = { '.js': 'text/javascript', '.html': 'text/html' };

for (const cfg of cfgs) {
    const usePin = cfg.startsWith('pin:'), variant = cfg.replace('pin:', '');
    const b = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox'] });
    try {
        const p = await b.newPage();
        await p.setRequestInterception(true);
        p.on('request', r => {
            const u = new URL(r.url());
            if (u.hostname !== 'vdx.test') return r.respond({ status: 204, body: '' });
            const f = u.pathname.startsWith('/pin/') ? path.join(pin, u.pathname.slice(5)) : path.join(tree, u.pathname);
            if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.respond({ contentType: types[path.extname(f)] || 'text/plain', body: fs.readFileSync(f) });
            r.respond({ status: 404, body: '' });
        });
        await p.goto(`http://vdx.test/tests/bench-typing/tear.html?variant=${variant}&cells=${cells}&spans=${spans}&upper=${upper}&depth=${depth}&lib=${usePin ? '/pin/lib/' : '/lib/'}`);
        await p.waitForFunction(`window.ready && document.querySelectorAll('tear-cell span').length >= ${cells} * ${spans} && document.getElementById('f')`, { timeout: 120000 });
        if (cpu > 1) { const c = await p.target().createCDPSession(); await c.send('Emulation.setCPUThrottlingRate', { rate: cpu }); }
        await p.focus('#f'); await new Promise(r => setTimeout(r, 500));
        await p.evaluate(() => { T.samples.length = 0; T.inputs.length = 0; T.vdx.length = 0; T.t0 = performance.now(); });
        await Promise.all([...TEXT].map((k, i) => new Promise(res => setTimeout(() => p.keyboard.press(k === ' ' ? 'Space' : k).then(res, res), i * delay))));
        const want = upper === '1' ? TEXT.toUpperCase() : TEXT;
        await p.waitForFunction((n, w) => document.querySelector('tear-cell span').textContent.length === n && document.getElementById('f').value.length >= 0 && !document.hidden &&
            [...document.querySelectorAll('tear-cell:last-child span')].every(s => s.textContent === document.querySelector('tear-cell span').textContent), { timeout: settleMs, polling: 200 }, TEXT.length, want).catch(() => {});
        await new Promise(r => setTimeout(r, 1500));
        const t = await p.evaluate(() => ({ samples: T.samples, inputs: T.inputs, vdx: T.vdx, value: document.getElementById('f').value, cell: document.querySelector('tear-cell span').textContent, ms: performance.now() - T.t0 }));
        // a tear: the field showed something that is not a prefix of what was typed, or went backwards
        const norm = (s) => s.toLowerCase();
        let back = 0, longest = 0; for (const s of t.samples) { if (s.length < longest) back++; longest = Math.max(longest, s.length); }
        const offPrefix = t.samples.filter(s => !norm(TEXT).startsWith(norm(s))).length;
        console.log(`${cfg.padEnd(9)} cells=${cells}x${spans} cpu=${cpu}x delay=${delay} upper=${upper} depth=${depth} | final field ${JSON.stringify(t.value)} ${t.value === want ? 'OK' : 'LOST'} | cells show ${JSON.stringify(t.cell)} | went backwards ${back} | not a prefix ${offPrefix} | yields/stops logged ${t.vdx.length} | ${Math.round(t.ms)} ms`);
        console.log(`          input events saw: ${JSON.stringify(t.inputs)}`);
        console.log(`          field showed:     ${JSON.stringify(t.samples)}`);
        if (t.vdx.length) console.log(`          ${t.vdx[0]}`);
    } finally { await b.close(); }
}
