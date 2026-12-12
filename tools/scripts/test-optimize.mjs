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
        check(`minify ${flags.join(' ')}: class fields and line-separated statements still parse`, r2.status === 0, (r2.stderr || '').split('\n').slice(0, 4).join(' | '));
    }
    // --dry-run writes nothing and creates no output directory; the parse check must not need it.
    const dry = spawnSync(process.execPath, [OPT, '-i', path.join(FIX, 'class-asi'), '-o', path.join(tmp, 'never-created'), '--dry-run', '-m'], { encoding: 'utf8' });
    check('--dry-run into a directory that does not exist: exit 0, nothing written',
        dry.status === 0 && !fs.existsSync(path.join(tmp, 'never-created')), `exit ${dry.status} ${(dry.stderr || '').split('\n').slice(0, 2).join(' | ')}`);
    // F3: a reassigned local is left as written (the rewrite dropped the write, exit 0);
    // a plain local is still rewritten.
    const re = build('reassigned-local');
    check('a reassigned local (=, +=, ++) is not rewritten to its initial path',
        re.includes('<p>${label}</p><p>${count}</p><p>${k}</p>') && !/contain\(\(\) => \(this\.state\.(q|n)\)\)/.test(re), re.split('\n').slice(5, 12).join(' | '));
    check('a plain local is still rewritten', /contain\(\(\) => \(this\.state\.r\)\)/.test(re), re.split('\n').slice(5, 12).join(' | '));
    // A constructor write to a linked() key makes it plain state (review r5, D4): the direct
    // write and the one-hop write (a method the constructor calls) report; a write in
    // mounted(), in a method the constructor does not call, or to a plain key does not.
    const lint = (dir) => spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(FIX, dir)], { encoding: 'utf8' }).stdout || '';
    const w = lint('linked-ctor/write');
    check('linked ctor write: the direct write reports', /direct\.js[\s\S]*?Constructor writes linked field "selectedKey" -/.test(w), w.slice(0, 300));
    check('linked ctor write: the one-hop write reports', /onehop\.js[\s\S]*?Constructor writes linked field "selectedKey" \(via this\._pick\(\)\)/.test(w), w.slice(0, 300));
    // One class finder (template-lint.js) feeds every lint: an anonymous class handed to
    // defineComponent and a class-field `state = {` are seen; a method shorthand in an
    // object literal the constructor builds runs later (review r6, C10)
    check('linked ctor write: an anonymous class passed to defineComponent reports', /class-expression\.js[\s\S]*?\[fx-ce\] Constructor writes linked field "x"/.test(w), w.slice(0, 600));
    check('linked ctor write: a class-field state literal reports', /class-field-state\.js[\s\S]*?Constructor writes linked field "x"/.test(w), w.slice(0, 600));
    const c = lint('linked-ctor/clean');
    check('linked ctor write: mounted(), an uncalled method, a plain key and writes in callbacks the constructor creates are clean', !/Constructor writes/.test(c), c.slice(0, 300));
    const s = lint('tc-shadow');
    check('TcShadow: a class field shadowing a prop reports in a named class and in an anonymous one', /anon\.js[\s\S]*?\[x-foo\] Class field "title" shadows/.test(s) && /named\.js[\s\S]*?\[FooNamed\] Class field "title" shadows/.test(s), s.slice(0, 600));
    check('t13 through the optimizer: a flag of an anonymous class reports', /anon\.js[\s\S]*?\[t13-bool-false\] on="false"/.test(s), s.slice(0, 600));
    // A page whose inline script cannot be tokenized is refused by every path that reads it,
    // not written through a catch (Astra round 1: --wrapped-only -m wrote it, exit 0).
    for (const flags of [[], ['-m'], ['--wrapped-only', '-m']]) {
        const out = path.join(tmp, 'html-refused' + flags.join(''));
        const r = spawnSync(process.execPath, [OPT, '-i', path.join(FIX, 'html-refused'), '-o', out, ...flags], { encoding: 'utf8' });
        check(`an inline <script> that cannot be tokenized refuses the page (${flags.join(' ') || 'no flags'})`,
            r.status === 1 && /page\.html: inline <script>/.test(r.stdout) && !fs.existsSync(path.join(out, 'page.html')) && !/\n\s+at /.test(r.stderr),
            `exit ${r.status}, written: ${fs.existsSync(path.join(out, 'page.html'))}, ${(r.stdout + r.stderr).trim().split('\n').slice(-2).join(' | ').slice(0, 160)}`);
    }
    // Source map columns count UTF-16 units: a name after an astral character maps to where it
    // is in the output string, not one column short.
    {
        const out = build('map-astral', '-m', '-s');
        const map = JSON.parse(fs.readFileSync(path.join(tmp, 'map-astral-m-s', 'a.js.map'), 'utf8'));
        const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
        let col = 0, name = 0, found = -1;
        for (const seg of map.mappings.split(';')[0].split(',')) {
            const v = []; let cur = 0, shift = 0;
            for (const ch of seg) { const d = B64.indexOf(ch); cur |= (d & 31) << shift; if (d & 32) shift += 5; else { v.push(cur & 1 ? -(cur >> 1) : cur >> 1); cur = 0; shift = 0; } }
            col += v[0];
            if (v.length > 4) { name += v[4]; if (map.names[name] === 'afterIcon') found = col; }
        }
        check('source map: a name after an astral character maps to its UTF-16 column', found !== -1 && found === out.indexOf('afterIcon'), `mapped column ${found}, the name is at ${out.indexOf('afterIcon')}`);
    }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} passed, ${fail} failed (${OPT})`);
process.exit(fail ? 1 : 0);
