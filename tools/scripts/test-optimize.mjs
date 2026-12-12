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
    // The build only inserts html.live(() => ( and )) around reactive slots.
    {
        const lines = (s) => s.split('\n');
        const src = lines(fs.readFileSync(path.join(FIX, 'live-slots/a.js'), 'utf8'));
        const want = lines(fs.readFileSync(path.join(FIX, 'live-slots.expected.js'), 'utf8')), got = lines(build('live-slots'));
        src.forEach((line, i) => {
            const name = line.match(/case: (.+?)(?: -->)?$/);
            if (name) check(`live slots: ${name[1]}`, got[i] === want[i], (got[i] || '').trim().slice(0, 120));
        });
        const al = build('live-aliases');
        for (const n of ['cart', 'basket']) check(`live slots: \${${n}.count} through a captured store, per class`, al.includes(`\${html.live(() => (${n}.count))}`), lines(al).filter(l => l.includes('return')).join(' | '));
        const wo = lines(build('wrapped-only', '--wrapped-only'));
        check('--wrapped-only: eval(opt(...)) becomes its function with html.live, the rest is untouched',
            wo[1] === 'export const a = { template: function() { return html`<p>${html.live(() => (this.state.a))}</p>`; } };'
            && wo[2] === 'export const b = { template: function() { return html`<p>${html.live(() => (this.state.b))}</p>`; } };'
            && wo[3] === 'export const c = { template() { return html`<p>${this.state.c}</p>`; } };', wo.slice(1, 4).join(' | '));
    }
    // ... and nothing else in our own trees: every source is a subsequence of its output, which
    // is longer by exactly the wrappers.
    {
        const open = 'html.live(() => (', close = '))';
        let files = 0, wraps = 0; const changed = [];
        const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory()
            ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]);
        for (const tree of ['ui', 'examples', 'site']) {
            const from = path.join(HERE, '../..', tree), to = path.join(tmp, tree);
            spawnSync(process.execPath, [OPT, '-i', from, '-o', to], { stdio: 'pipe' });
            for (const f of walk(to).filter(f => f.endsWith('.js'))) {
                const src = fs.readFileSync(path.join(from, path.relative(to, f)), 'utf8'), out = fs.readFileSync(f, 'utf8');
                const k = out.split(open).length - src.split(open).length;
                let i = 0; for (const c of out) if (src.startsWith(c, i)) i += c.length;
                files++; wraps += k;
                if (i !== src.length || out.length !== src.length + k * (open.length + close.length)) changed.push(path.relative(tmp, f));
            }
        }
        check('ui, examples, site: the build only inserts wrappers', changed.length === 0 && files > 100 && wraps > 100,
            `${changed.length} of ${files} files changed otherwise (${wraps} wraps): ${changed.slice(0, 5).join(', ')}`);
        console.log(`  ${wraps} wraps in ${files} files`);
    }
    // The capture lint. --strict is accepted and changes nothing, so every row runs both ways.
    const lintRun = (dir, ...flags) => { const r = spawnSync(process.execPath, [OPT, '-l', '-i', path.join(FIX, dir), ...flags], { encoding: 'utf8' }); return { status: r.status, out: r.stdout || '' }; };
    for (const flags of [[], ['--strict']]) {
        const label = flags.join('') || 'no flags';
        const cap = lintRun('capture/contain', ...flags);
        check(`a name captured by a hand-written contain() is an error (${label})`, cap.status === 2
            && /'label'[^\n]*read this\.state\.q inside the contain\(\)/.test(cap.out) && /'twice'[^\n]*inside the contain\(\)/.test(cap.out) && /'r' \(this\.state\.r with a default\)/.test(cap.out), `exit ${cap.status} ${cap.out.slice(60, 400)}`);
        check(`capture lint: the second template() of a file is looked at (${label})`, /second\.js[\s\S]*Line 7: contain\(\) captures 'name'/.test(cap.out), cap.out.slice(60, 400));
        const clean = lintRun('capture/clean', ...flags);
        for (const f of fs.readdirSync(path.join(FIX, 'capture/clean')))
            check(`capture lint: ${f} is clean (${label})`, !clean.out.includes(f), clean.out.slice(60, 500));
        check(`capture lint: the clean files exit 0 (${label})`, clean.status === 0, `exit ${clean.status}`);
        const body = lintRun('capture/body', ...flags), loud = lintRun('capture/body', '--verbose', ...flags);
        check(`a template-body capture is advice, shown with --verbose only (${label})`, body.status === 0 && loud.status === 0
            && !body.out.includes('this.state.q') && /Line 3: [^\n]*still re-runs when this\.state\.q changes[^\n]*read this\.state\.q in the slot/.test(loud.out), `exit ${body.status}/${loud.status} ${loud.out.slice(60, 400)}`);
    }
    {
        const copy = path.join(tmp, 'auto-fix'), file = path.join(copy, 'parameter.js');
        fs.cpSync(path.join(FIX, 'capture/clean'), copy, { recursive: true });
        const before = fs.readFileSync(file, 'utf8');
        const r = spawnSync(process.execPath, [OPT, '-i', copy, '--lint-only', '--auto-fix'], { encoding: 'utf8' });
        check('--auto-fix is refused: exit 1, names -l, the file is not touched',
            r.status === 1 && /--auto-fix was removed[^\n]*--lint-only/.test(r.stderr) && fs.readFileSync(file, 'utf8') === before, `exit ${r.status}, edited: ${fs.readFileSync(file, 'utf8') !== before}`);
    }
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
