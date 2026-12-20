// node tests/bench-typing/run.mjs [--pin /path/to/v1.3.0/tree] [--delay 80] [--cpu 1] [--rows 10000] [--field xmodel] [--runs 3] cfg...
// cfg: <variant>[:<delay>], variant one | onef | base | f | cf (app.js), delay paint (default) or ms: one, onef:paint, onef:150
// ("pin:" serves lib/ from --pin). Not part of any suite.
// Keys are sent on a fixed schedule and not awaited: a busy page does not slow the typist.
// Input lag, one LAG line per run: Event Timing's keydown duration (hardware key -> the next paint after its
// handlers, so the letter in the box; 8 ms granularity, a key under 16 ms is not reported and counts 0),
// its input delay (processingStart - startTime), and fMed/fP90 (key send -> the first frame callback after it).
// A floor to compare with: the same keys on --rows 100 one. Round of 2026-12-20-v1-4-debounced-narrow-review.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)), tree = path.resolve(here, '../..');
const argv = process.argv.slice(2);
const opt = (name, d) => { const i = argv.indexOf('--' + name); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const pin = opt('pin', '/working/vdx-web'), delay = Number(opt('delay', 80)), cpu = Number(opt('cpu', 1)), rows = opt('rows', '10000'), field = opt('field', 'xmodel'), runs = Number(opt('runs', 3)), rowkind = opt('rowkind', 'li'), nkeys = Number(opt('keys', 18)), extra = opt('extra', '');
const cfgs = argv.length ? argv : ['one', 'onef:paint', 'onef:150'];
const puppeteer = createRequire(path.join(tree, 'tests/e2e/package.json'))('puppeteer');
const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css' };
const PAT = ['k', 'a', 'Backspace', 'Backspace', 'n', 'e', 'Backspace', 'Backspace', 'r', 'o', 'Backspace', 'Backspace', 't', 'i', 'Backspace', 'Backspace', 'm', 'u', 'Backspace', 'Backspace'];
const KEYS = Array.from({ length: nkeys }, (_, i) => PAT[i % PAT.length]);
const FINAL = KEYS.reduce((s, k) => k === 'Backspace' ? s.slice(0, -1) : s + k, '');
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };

async function one(cfg) {
    const usePin = cfg.startsWith('pin:'); const [variant, clock = 'paint'] = cfg.replace('pin:', '').split(':');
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
        const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if ((m.type() === 'error' && !/Failed to load resource/.test(m.text())) || /\[VDX\]/.test(m.text())) errors.push(m.text().slice(0, 160)); });
        await p.goto(`http://vdx.test/tests/bench-typing/index.html?variant=${variant}&delay=${clock}&rows=${rows}&rowkind=${rowkind}&field=${field}${extra ? '&' + extra : ''}&lib=${usePin ? '/pin/lib/' : '/lib/'}`);
        await p.waitForFunction('window.ready', { timeout: 60000 });
        await p.waitForFunction(`document.querySelectorAll('li').length === ${rows}`, { timeout: 120000 });
        if (cpu > 1) { const c = await p.target().createCDPSession(); await c.send('Emulation.setCPUThrottlingRate', { rate: cpu }); }
        await p.focus('#q');
        await new Promise(r => setTimeout(r, 300));
        await p.evaluate(() => { M.filters = 0; M.filterMs = 0; M.renders = 0; M.keys.length = 0; M.long.length = 0; M.t0 = performance.now(); M.gap = 0; M.beat = performance.now(); M.partial = 0; M.rightN = 0; M.staleMax = 0; M.staleFrom = null; M.cellCtor = M.cellMounted = M.cellUnmounted = 0; M.kd.length = 0; });
        const wall = [];
        const sent = KEYS.map((k, i) => new Promise(res => setTimeout(() => { wall[i] = Date.now(); p.keyboard.press(k).then(res, res); }, i * delay)));
        await Promise.all(sent);
        // quiet: every key painted, and the list equals the filter of the field's text
        await p.waitForFunction(() => M.keys.length && M.keys.every(k => k.painted) &&
            document.querySelector('.count').textContent === String(M.expect(document.getElementById('q').value)) &&
            document.querySelectorAll('li').length === M.expect(document.getElementById('q').value), { timeout: 30000, polling: 50 }).catch(() => errors.push('never converged'));
        await new Promise(r => setTimeout(r, 300));
        const m = await p.evaluate(() => ({ keys: M.keys, filters: M.filters, filterMs: M.filterMs, renders: M.renders, long: M.long, events: M.events,
            origin: performance.timeOrigin, value: document.getElementById('q').value, count: document.querySelector('.count').textContent, li: document.querySelectorAll('li').length,
            expect: M.expect(document.getElementById('q').value), done: performance.now() - M.t0, gap: M.gap, right: M.right === null ? NaN : M.right, exact: M.exact(), partial: M.partial, rightN: M.rightN, staleMax: M.staleMax, cells: [M.cellCtor, M.cellMounted, M.cellUnmounted] }));
        // wall clock: from the typist's send to the task after the frame that shows the key
        // Event Timing: keydown durations >= 16 ms are reported (rounded to 8); a key not reported painted within 16 ms
        const kd = await p.evaluate(() => M.kd), n = m.keys.length;
        const durs = [...kd.map(e => e.dur), ...Array(Math.max(0, n - kd.length)).fill(0)], dels = [...kd.map(e => e.delay), ...Array(Math.max(0, n - kd.length)).fill(0)];
        const latF = m.keys.map((k, i) => m.origin + k.frame - wall[i]);
        console.log('LAG', cfg, JSON.stringify({ n, reported: kd.length, durMed: Math.round(q(durs, .5)), durP90: Math.round(q(durs, .9)), durMax: Math.round(Math.max(...durs)), over50: durs.filter(d => d > 50).length, over100: durs.filter(d => d > 100).length, delayMed: Math.round(q(dels, .5)), delayMax: Math.round(Math.max(...dels)), fMed: Math.round(q(latF, .5)), fP90: Math.round(q(latF, .9)) }));
        const lat = m.keys.map((k, i) => m.origin + k.painted - wall[i]), inDelay = m.keys.map((k, i) => m.origin + k.handler - wall[i]);
        return { cfg, keys: m.keys.length, latMed: q(lat, 0.5), latP90: q(lat, 0.9), latMax: Math.max(...lat), delayMed: q(inDelay, 0.5), delayMax: Math.max(...inDelay),
            filters: m.filters, renders: m.renders, filterMs: m.filterMs, longSum: m.long.reduce((a, c) => a + c, 0), longMax: Math.max(0, ...m.long), done: m.done, gap: m.gap, tail: m.origin + m.right - wall[wall.length - 1], partial: m.partial, rightN: m.rightN, staleMax: m.staleMax, ctor: m.cells[0],
            typedOk: m.value === FINAL, torn: m.keys.filter(k => k.shown !== undefined && k.shown.length < k.value.length && !k.value.startsWith(k.shown)).length,
            converged: m.li === m.expect && Number(m.count) === m.expect && m.exact, errors };
    } finally { await b.close(); }
}

const r0 = (n) => Math.round(n);
console.log(`rows=${rows} delay=${delay}ms cpu=${cpu}x field=${field} runs=${runs} (median of runs) keys=${KEYS.length}`);
console.log('load ' + fs.readFileSync('/proc/loadavg', 'utf8').trim());
console.log('cfg        | key->paint med / p90 / max ms | longest block ms | last key -> right list ms | times the list caught up / longest behind ms | filter runs | long tasks sum ms | frames count!=rows | row ctors | typed ok | converged');
for (const cfg of cfgs) {
    const rs = []; for (let i = 0; i < runs; i++) rs.push(await one(cfg));
    const med = (k) => r0(q(rs.map(r => r[k]), 0.5));
    console.log(`${cfg.padEnd(10)} | ${med('latMed')} / ${med('latP90')} / ${med('latMax')} | ${med('gap')} | ${med('tail')} | ${med('rightN')} / ${med('staleMax')} | ${med('filters')} | ${med('longSum')} | ${med('partial')} | ${med('ctor')} | ${rs.every(r => r.typedOk)} | ${rs.every(r => r.converged)}${rs.some(r => r.errors.length) ? ' | ERR ' + JSON.stringify(rs.flatMap(r => r.errors).slice(0, 3)) : ''}`);
}
