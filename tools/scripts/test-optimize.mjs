#!/usr/bin/env node
// tools/optimize.js fixture suite. No server.
//   node tools/scripts/test-optimize.mjs [path/to/optimize.js]
// The optional argument runs the same assertions against another optimizer (e.g. main's), which
// is how each assertion is shown to fail on the code it guards against.
import { spawnSync } from 'child_process';
import { SourceMap } from 'module';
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
    // Without -m the build copies: only eval(opt(fn)) is replaced, by fn, and only where it is code.
    const inOut = (name, files, ...flags) => {
        const from = path.join(tmp, name), to = path.join(tmp, name + '-out' + flags.join(''));
        for (const [f, text] of Object.entries(files)) { fs.mkdirSync(from, { recursive: true }); fs.writeFileSync(path.join(from, f), text); }
        const r = spawnSync(process.execPath, [OPT, '-i', from, '-o', to, ...flags], { encoding: 'utf8' });
        return { status: r.status, log: r.stdout + r.stderr, read: (f) => fs.existsSync(path.join(to, f)) ? fs.readFileSync(path.join(to, f), 'utf8') : null };
    };
    for (const [name, src, want] of [
        ['a function', 'const a = eval(opt(function() { return html`<p>${this.state.a}</p>`; }));', 'const a = function() { return html`<p>${this.state.a}</p>`; };'],
        ['an arrow, a trailing comma, a comment, space between the parens', 'const a = eval(opt(() => // why\n  html`<p>${x}</p>`, // end\n) );', 'const a = function() { return html`<p>${x}</p>`; };'],
        ['an arrow with a body', 'const a = eval(opt(() => { return 1; }));', 'const a = function() { return 1; };'],
        ['on a prototype, no semicolon', 'A.prototype.template = eval(opt(function() {\n    return html`<p>${this.state.a}</p>`;\n}))\n\ndefineComponent("a-b", A);', 'A.prototype.template = function() {\n    return html`<p>${this.state.a}</p>`;\n}\n\ndefineComponent("a-b", A);'],
        ['two in a file, as a property', 'const a = { template: eval(opt(() => 1)) }, b = { template: eval(opt(() => ({ n: 2 }))), };', 'const a = { template: function() { return 1; } }, b = { template: function() { return ({ n: 2 }); }, };'],
        ['the words in a string and a comment', 'const help = "eval(opt(() => 1))"; // eval(opt(() => 1))', null],
        ['an eval() and an opt() apart', 'const a = eval("1"), b = opt(f);', null],
    ]) for (const flags of [[], ['--wrapped-only']]) {
        const r = inOut('strip-' + name.replace(/\W+/g, '-'), { 'a.js': src }, ...flags);
        check(`eval(opt()) ${flags.join('')}: ${name}`, r.status === 0 && r.read('a.js') === (want ?? src), `exit ${r.status}: ${r.read('a.js')}`);
    }
    // Any other eval(opt()) stops the build, with the line and what to write: nothing is written for the file.
    for (const [name, src] of Object.entries({
        'called at once': 'const z = eval(opt(() => 1))();', 'a name': 'const z = eval(opt(f));', 'an argument': 'run(eval(opt(() => 1)));', 'a statement': 'eval(opt(function() { }));',
        'an operator after it': 'const z = eval(opt(() => 1)) instanceof Function;', 'a ( on the next line': 'const z = eval(opt(() => 1))\n(g)();', 'a member': 'const z = x.eval(opt(() => 1));',
        'an optional call': 'const z = eval?.(opt(() => 1));', 'a parameter': 'const z = eval(opt((x) => x));', 'async': 'const z = eval(opt(async () => 1));', 'a generator': 'const z = eval(opt(function*() { }));',
        'two arguments': 'const z = eval(opt(() => 1, 2));', 'parentheses': 'const z = eval(opt((() => 1)));', 'more in the eval()': 'const z = eval(opt(() => 1) + "");', 'a ${}': 'const z = `${eval(opt(() => 1))}`;',
        'a name of its own': 'const z = eval(opt(function f() { }));', 'a call on the function': 'const z = eval(opt(function() { }.bind(1)));', 'a default export': 'export default eval(opt(function() { }));',
    })) {
        const r = inOut('refuse-' + name.replace(/\W+/g, '-'), { 'a.js': '\n' + src, 'ok.js': 'const a = 1;' });
        check(`eval(opt()) refused: ${name}`, r.status === 1 && r.read('a.js') === null && r.read('ok.js') === 'const a = 1;' && /a\.js: line 2: the build replaces eval\(opt\(\)\) only as a whole value/.test(r.log), `exit ${r.status}: ${r.read('a.js')}`);
    }
    {
        const r = inOut('refuse-page', { 'p.html': '<script>eval(opt(() => 1))();</script>' });
        check('eval(opt()) refused: in a page', r.status === 1 && r.read('p.html') === null && /p\.html: inline <script>: line 1: the build replaces/.test(r.log), `exit ${r.status}: ${r.read('p.html')}`);
    }
    for (const tree of ['ui', 'examples', 'site']) {
        const from = path.join(HERE, '../..', tree), to = path.join(tmp, tree), changed = [];
        const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.name === 'node_modules' || e.name.startsWith('.') ? []
            : e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? [path.relative(from, path.join(d, e.name))] : []);
        const r = spawnSync(process.execPath, [OPT, '-i', from, '-o', to], { encoding: 'utf8' }), files = walk(from);
        for (const f of files) if (!fs.existsSync(path.join(to, f)) || !fs.readFileSync(path.join(from, f)).equals(fs.readFileSync(path.join(to, f)))) changed.push(f);
        check(`${tree}: built without -m, every file is there and is the same`, r.status === 0 && files.length > 30 && changed.length === 0,
            `exit ${r.status}, ${changed.length} of ${files.length} differ: ${changed.slice(0, 5).join(', ')}`);
    }
    // Which <script> of a page is JavaScript, and that what is written of it parses.
    {
        const js = 'const  a  =  eval(opt(() => 1));', built = 'const a=function(){return 1;};', data = '{"a":  "it\'s eval(opt(() => 1))"}';
        for (const [open, isJs] of [['<script>', true], ['<script type=module>', true], ['<script type="">', true], ['<SCRIPT TYPE="Module">', true], ['<script data-type="json">', true],
            ['<script data-src="x">', true], ['<script data-note="a > b">', true], ['<script type="text/plain">', false], ['<script type=text/html>', false], ['<script type="application/json">', false], ['<script src="x.js">', false]]) {
            const text = isJs ? js : data, r = inOut('page' + open.replace(/\W+/g, '-') + isJs, { 'p.html': `${open}${text}</script>` }, '-m');
            check(`page script ${open} is ${isJs ? 'built' : 'kept as written'}`, r.status === 0 && r.read('p.html') === `${open}${isJs ? built : data}</script>`, `exit ${r.status}: ${r.read('p.html')}`);
        }
        // What a page script, a data block or a preserved element holds is its own text, markup or not.
        for (const [name, page, want = page] of [
            ['a <code> in JSON', '<script type="application/json">{"x":"<code>AA</code>"}</script>'],
            ['a <style> in JSON', '<script type="application/json">{"x":"<style> a { color: red; } </style>"}</script>'],
            ['a <pre> in two strings of a script', '<script>const x="<pre>";console.log("</pre>");</script>'],
            ['a <textarea> with a <code> in it', '<textarea><code>a  b</code></textarea>'],
            ['a < before a regex', '<script>console.log(1 < /script>/.test(s));</script>', '<script>console.log(1< /script>/.test(s));</script>'],
            ['a string that only starts like an end tag', '<script>const s="</scripts>";</script>'],
            ['the first of two type attributes decides', '<script type="text/plain" TYPE="module">const  z  =  1;</script>'],
            ['a <style> of the page', '<style> a { color: red; } </style>', '<style>a{color:red}</style>'],
            ['a classic script in sloppy mode', '<script>var  await = 010; with (Math) { var z = PI; }</script>', '<script>var await=010;with (Math){var z=PI;}</script>'],
        ]) {
            const r = inOut('own-' + name.replace(/\W+/g, '-'), { 'p.html': page }, '-m');
            check(`page: ${name}`, r.status === 0 && r.read('p.html') === want, `exit ${r.status}: ${r.read('p.html')}`);
        }
        for (const [name, page] of [['an export in a classic script', '<script>  export const n = 3; </script>'], ['await in a classic script', '<script>  await 0; </script>'], ['with in a module', '<script type="module">  with (obj) {} </script>']]) {
            const r = inOut('kind-' + name.replace(/\W+/g, '-'), { 'p.html': page }, '-m');
            check(`page: ${name} does not parse`, r.status === 1 && /p\.html: inline <script>: SyntaxError/.test(r.log), `exit ${r.status}`);
        }
        const r = inOut('page-broken', { 'p.html': '<script type="module">let x\n+1</script>' }, '-m');      // the minifier's known limit
        check('a page whose minified script does not parse is reported', r.status === 1 && /p\.html: inline <script>: SyntaxError/.test(r.log), `exit ${r.status}`);
    }
    // The capture lint, each case with the severity it must have.
    {
        const { cases } = await import('./fixtures/optimize/capture-cases.mjs');
        const dir = path.join(tmp, 'capture');
        fs.mkdirSync(dir);
        cases.forEach(([, , src], i) => fs.writeFileSync(path.join(dir, `c${i}.js`), src));
        const run = (...flags) => spawnSync(process.execPath, [OPT, '-l', '-i', dir, ...flags], { encoding: 'utf8' });
        const r = run(), found = {};
        let file;
        for (const line of r.stdout.replace(/\x1b\[\d+m/g, '').split('\n')) {
            file = /^(c\d+)\.js$/.exec(line)?.[1] ?? file;
            const m = /^\s+([✗⚠]) (Line \d+: \[c1-capture\] '(\w+)'.*)/.exec(line);
            if (m) (found[file] ??= []).push({ finding: `${m[1] === '✗' ? 'error' : 'warn'} ${m[3]}`, text: m[2] });
        }
        cases.forEach(([name, want, , says = /^/], i) => {
            const got = found['c' + i] || [], list = got.map(g => g.finding).join(', ');
            check(`capture lint: ${name}`, list === want && got.every(g => says.test(g.text)), `got "${list}", want "${want}" ${says}; ${got[0]?.text || ''}`);
        });
        check('capture lint: --disable c1-capture', !run('--disable', 'c1-capture').stdout.includes('c1-capture'));
        check('capture lint: an error exits 2, and --strict changes nothing', r.status === 2 && run('--strict').status === 2 && run('--strict').stdout === r.stdout, `exit ${r.status}`);
        const mixed = path.join(tmp, 'capture-mixed');
        fs.mkdirSync(mixed);
        for (const level of ['error', 'warn']) fs.writeFileSync(path.join(mixed, level + '.js'), cases.find(c => c[1].startsWith(level))[2]);
        check('the total counts the files that hold an error', /Total: 1 issue\(s\) in 1 file\(s\)/.test(spawnSync(process.execPath, [OPT, '-l', '-i', mixed], { encoding: 'utf8' }).stdout));
        const warnOnly = path.join(tmp, 'capture-warn');
        fs.mkdirSync(warnOnly);
        fs.writeFileSync(path.join(warnOnly, 'a.js'), cases.find(c => c[1].startsWith('warn'))[2]);
        const shown = spawnSync(process.execPath, [OPT, '-l', '-i', warnOnly], { encoding: 'utf8' });
        check('capture lint: a warning is shown without --verbose and exits 0', shown.status === 0 && /⚠.*\[c1-capture\]/.test(shown.stdout), `exit ${shown.status}`);
    }
    // What the lint reads: a tests/ tree it skips cannot fail it, and nothing read is not a pass.
    {
        const dir = path.join(tmp, 'lint-scope');
        fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'a.js'), 'const ok = 1;\n'); fs.writeFileSync(path.join(dir, 'tests/incomplete.js'), '(\n');
        const run = (...flags) => spawnSync(process.execPath, [OPT, ...flags], { encoding: 'utf8' });
        const r = run('--templates-only', '-i', dir);
        check('--templates-only: a refused file under tests/ warns and does not fail', r.status === 0 && /Warning: tests.incomplete\.js/.test(r.stderr), `exit ${r.status}`);
        check('--lint-only reads tests/, so the same file fails it', run('-l', '-i', dir).status === 2);
        for (const flag of ['--templates-only', '-l']) check(`${flag} over no JavaScript file exits 1`, run(flag, '-i', path.join(FIX, 'html-refused')).status === 1);
    }
    {
        const copy = path.join(tmp, 'auto-fix'), file = path.join(copy, 'a.js');
        fs.cpSync(path.join(FIX, 'class-asi'), copy, { recursive: true });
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
    // A page whose inline script cannot be tokenized is refused by every path that rewrites it,
    // not written through a catch (Astra round 1: --wrapped-only -m wrote it, exit 0).
    for (const flags of [['-m'], ['--wrapped-only', '-m']]) {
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
        const sb = inOut('map-shebang', { 'a.js': '#!/usr/bin/env node\nconst ans = 42;\n' }, '-s');
        const entry = new SourceMap(JSON.parse(sb.read('a.js.map'))).findEntry(1, sb.read('a.js').split('\n')[1].indexOf('ans'));
        check('source map: a hashbang line moves the mappings down', entry.originalLine === 0 && entry.originalColumn === 6, JSON.stringify(entry));
        const sm = inOut('map-opt', { 'a.js': 'const t = eval(opt(() => html`${this.state.x}`)); const after = 1;\n' }, '-s');
        const m2 = JSON.parse(sm.read('a.js.map')), at = new SourceMap(m2).findEntry(0, sm.read('a.js').indexOf('after'));
        check('source map: a name after a stripped eval(opt()) maps to where the embedded source has it', at.originalColumn === m2.sourcesContent[0].indexOf('after'), `column ${at.originalColumn}, the name is at ${m2.sourcesContent[0].indexOf('after')}`);
    }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} passed, ${fail} failed (${OPT})`);
process.exit(fail ? 1 : 0);
