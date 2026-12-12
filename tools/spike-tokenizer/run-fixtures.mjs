// Tokenizer spike, Step 1: the acceptance fixtures (round 2026-12-11-v1-4-tiers-1-3-codex, Area F).
//   node tools/spike-tokenizer/run-fixtures.mjs [--tools <dir>]   (default: this tree's tools/)
// Red against the Area D tip's tools (d041af61), and the bar the spike's tools are held to.
// Rows: opt = optimizer rewrite (O4/D1) by its text, optr = the same by RUNNING source and output,
// min = minifier behaviour, by running source and output (optimize.js -m, bundler -c and -s) and
// comparing the whole stdout and the exit status, parse = the output parses, lint = t10 count.
// "info" rows (F3's lost rewrites) record which way a correct output went; they never fail.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const FX = join(HERE, 'fixtures');
const ti = process.argv.indexOf('--tools');
const TOOLS = resolve(ti > 0 ? process.argv[ti + 1] : join(HERE, '..'));
const tmp = mkdtempSync(join(tmpdir(), 'tok-fx-'));
const rows = [];
const row = (kind, name, ok, detail, info = false) => rows.push({ kind, name, ok, detail, info });
const node = (args, opts = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 60000, ...opts });
const lastLine = (s) => (s || '').trim().split('\n').pop();
// What a program did: its whole stdout and its exit status. A matching last line hid earlier
// wrong output, and a dropped status hid a crash after the last print (Astra round 1).
const ran = (file) => { const r = node([file]); return { out: r.stdout || '', status: r.status, err: lastLine(r.stderr).slice(0, 80) }; };
const same = (a, b) => a.out === b.out && a.status === b.status;
const show = (r) => `${JSON.stringify(r.out.trim().replace(/\n/g, ' | ').slice(0, 60))}${r.status === 0 ? '' : ` exit ${r.status}: ${r.err}`}`;

// ---- optimizer rewrites
{
    const out = join(tmp, 'opt-out');
    node([join(TOOLS, 'optimize.js'), '-i', join(FX, 'opt'), '-o', out]);
    const MUST_KEEP = { f1a: 1, f1b: 1, f1c: 1, f1d: 1, f2: 2, dd: 1 };
    for (const f of readdirSync(join(FX, 'opt'))) {
        const name = f.replace(/\.js$/, '');
        let text;
        try { text = readFileSync(join(out, f), 'utf8'); } catch { row('opt', name, false, 'no output'); continue; }
        const rewritten = (text.match(/this\.state\.q\)\)\}/g) || []).length;
        if (name in MUST_KEEP) row('opt', name, rewritten === 0, rewritten ? `${rewritten} slot(s) rewritten to this.state.q` : 'kept');
        else if (name === 'ctl') row('opt', name, rewritten === 1, rewritten ? 'rewritten (control)' : 'control lost its rewrite');
        else row('opt', name, true, rewritten ? 'rewritten' : 'lost rewrite (output correct)', true);
    }
}

// ---- minifiers: run source and outputs, compare stdout
{
    const src = join(FX, 'min');
    const expect = {};
    for (const f of readdirSync(src)) expect[f] = ran(join(src, f));
    const optOut = join(tmp, 'min-opt');
    node([join(TOOLS, 'optimize.js'), '-i', src, '-o', optOut, '-m']);
    for (const f of readdirSync(src)) {
        const name = f.replace(/\.js$/, '');
        const check = (label, file) => {
            const got = ran(file);
            row('min', `${name} ${label}`, same(got, expect[f]), same(got, expect[f]) ? show(got) : `source ${show(expect[f])}, output ${show(got)}`);
        };
        check('optimize -m', join(optOut, f));
        for (const flag of ['-c', '-s']) {
            const o = join(tmp, `b${flag}`, f);
            mkdirSync(dirname(o), { recursive: true });
            const b = node([join(TOOLS, 'bundler-esm.js'), '-e', join(src, f), '-o', o, flag]);
            if (b.status !== 0) { row('min', `${name} bundler ${flag}`, false, `bundler refused: ${lastLine(b.stdout + b.stderr).slice(0, 80)}`); continue; }
            check(`bundler ${flag}`, o);
        }
    }
}

// ---- optimizer, by running: source and optimized output must print the same
{
    const src = join(FX, 'opt-run');
    const out = join(tmp, 'opt-run-out');
    node([join(TOOLS, 'optimize.js'), '-i', src, '-o', out]);
    for (const f of readdirSync(src)) {
        // no output is a failure, not a match with a source that also failed to run
        if (!existsSync(join(out, f))) { row('optr', f.replace(/\.js$/, ''), false, 'no output (refused, or the optimizer crashed)'); continue; }
        const want = ran(join(src, f)), got = ran(join(out, f));
        row('optr', f.replace(/\.js$/, ''), same(got, want), same(got, want) ? show(got) : `source ${show(want)}, output ${show(got)}`);
    }
}

// ---- parse: the real file the minifier broke (the repository's own, not a copy that can drift)
{
    const inDir = join(tmp, 'parse-in'), out = join(tmp, 'parse-out');
    mkdirSync(inDir, { recursive: true });
    let copied = true;
    try { copyFileSync(join(HERE, '..', '..', 'ui', 'form', 'vdx-highlight.js'), join(inDir, 'vdx-highlight.js')); } catch { copied = false; row('parse', 'ui/form/vdx-highlight.js', false, 'the source file is missing'); }
    if (copied) node([join(TOOLS, 'optimize.js'), '-i', inDir, '-o', out, '-m']);
    const mjs = join(tmp, 'vdx-highlight.mjs');
    if (copied) try { copyFileSync(join(out, 'vdx-highlight.js'), mjs); } catch { copied = false; row('parse', 'ui/form/vdx-highlight.js', false, 'no output'); }
    if (copied) {
        const r = node(['--check', mjs]);
        row('parse', 'ui/form/vdx-highlight.js optimize -m', r.status === 0, r.status === 0 ? 'parses' : lastLine(r.stderr).slice(0, 100));
    }
}

// ---- lint: t10 count per file, from the name (expectN)
{
    const r = node([join(TOOLS, 'template-lint.js'), join(FX, 'lint'), '--json']);
    let found = [];
    try { found = JSON.parse(r.stdout); } catch { row('lint', 'json', false, 'no JSON: ' + lastLine(r.stdout + r.stderr)); }
    for (const f of readdirSync(join(FX, 'lint'))) {
        const want = +f.match(/\.expect(\d+)\.js$/)[1];
        const entry = found.find(e => e.relative === f);
        const got = entry ? entry.issues.filter(i => i.checkId === 't10-inline-events').length : 0;
        // a file the lint refused was not checked: zero findings there is not "expect0"
        const refused = !!entry && entry.issues.some(i => i.checkId === 't0-scan');
        row('lint', f.replace(/\.expect\d+\.js$/, ''), got === want && !refused, refused ? 'refused (t0-scan): nothing was checked' : `t10 ${got}, want ${want}`);
    }
}

rmSync(tmp, { recursive: true, force: true });
const fails = rows.filter(r => !r.ok && !r.info);
for (const r of rows) console.log(`${r.info ? 'info' : r.ok ? 'ok  ' : 'FAIL'}  ${r.kind.padEnd(5)} ${r.name.padEnd(26)} ${r.detail}`);
console.log(`\n${rows.length - fails.length}/${rows.length} rows pass (tools: ${TOOLS})`);
process.exit(fails.length ? 1 : 0);
