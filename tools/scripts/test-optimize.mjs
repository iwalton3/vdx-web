#!/usr/bin/env node
// tools/optimize.js fixture suite. No server.
//   node tools/scripts/test-optimize.mjs [path/to/optimize.js]
// The optional argument runs the same assertions against another optimizer (e.g. main's), which
// is how each assertion is shown to fail on the code it guards against.
import { spawnSync } from 'child_process';
import fs from 'fs'; import path from 'path'; import os from 'os';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const OPT = path.resolve(process.argv[2] || path.join(HERE, '../optimize.js'));
const FIX = path.join(HERE, 'fixtures/optimize');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vdx-optimize-test-'));
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : '  -- ' + detail}`); };
const build = (fixture, ...flags) => {
    const out = path.join(tmp, fixture + flags.join(''));
    // the exit code is not this check's subject: an optimizer with F3 exits 1 on output that
    // does not parse, which is the very thing the parse check below reports
    spawnSync(process.execPath, [OPT, '-i', path.join(FIX, fixture), '-o', out, ...flags], { stdio: 'pipe' });
    return fs.readFileSync(path.join(out, 'a.js'), 'utf8');
};

try {
    // The minifier keeps an ASI-significant newline between class fields even when a comment
    // sits between them (`static props = {...}` // c `static model = ...` glued into a
    // syntax error in mrepo's optimized build).
    for (const flags of [['-m'], ['-m', '-s']]) {
        const min = build('class-asi', ...flags);
        const f = path.join(tmp, 'class-asi-check.mjs'); fs.writeFileSync(f, min);
        const r2 = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
        check(`minify ${flags.join(' ')}: class fields separated by comments still parse`, r2.status === 0, (r2.stderr || '').split('\n').slice(0, 4).join(' | '));
    }
    // --dry-run writes nothing and creates no output directory; the parse check must not need it.
    const dry = spawnSync(process.execPath, [OPT, '-i', path.join(FIX, 'class-asi'), '-o', path.join(tmp, 'never-created'), '--dry-run', '-m'], { encoding: 'utf8' });
    check('--dry-run into a directory that does not exist: exit 0, nothing written',
        dry.status === 0 && !fs.existsSync(path.join(tmp, 'never-created')), `exit ${dry.status} ${(dry.stderr || '').split('\n').slice(0, 2).join(' | ')}`);
    // A constructor write to a linked() key makes it plain state (review r5, D4): the direct
    // write and the one-hop write (a method the constructor calls) report; a write in
    // mounted(), in a method the constructor does not call, or to a plain key does not.
    const lint = (dir) => spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(FIX, dir)], { encoding: 'utf8' }).stdout || '';
    const w = lint('linked-ctor/write');
    check('linked ctor write: the direct write reports', /direct\.js[\s\S]*?Constructor writes linked field "selectedKey" -/.test(w), w.slice(0, 300));
    check('linked ctor write: the one-hop write reports', /onehop\.js[\s\S]*?Constructor writes linked field "selectedKey" \(via this\._pick\(\)\)/.test(w), w.slice(0, 300));
    const c = lint('linked-ctor/clean');
    check('linked ctor write: mounted(), an uncalled method, a plain key and writes in callbacks the constructor creates are clean', !/Constructor writes/.test(c), c.slice(0, 300));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} passed, ${fail} failed (${OPT})`);
process.exit(fail ? 1 : 0);
