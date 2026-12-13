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
    const inOut = (name, files, ...flags) => {
        const from = path.join(tmp, name), to = path.join(tmp, name + '-out' + flags.join(''));
        for (const [f, text] of Object.entries(files)) { fs.mkdirSync(from, { recursive: true }); fs.writeFileSync(path.join(from, f), text); }
        const r = spawnSync(process.execPath, [OPT, '-i', from, '-o', to, ...flags], { encoding: 'utf8' });
        return { status: r.status, log: r.stdout + r.stderr, read: (f) => fs.existsSync(path.join(to, f)) ? fs.readFileSync(path.join(to, f), 'utf8') : null };
    };
    // eval(opt()) is deprecated: the build leaves it as written and names it, and remove-opt.mjs takes it out.
    {
        const files = {
            'a.js': '#!/usr/bin/env node\nconst a = eval(opt(function() { const b = eval(opt(() => 1)); return b; }),);\nalert(12);',
            'b.js': '// eval(opt(() => 1))\nconst b = run(`${eval(opt(f))}`), s = "eval(opt(f))", o = opt(f), e = eval("1");',
            'not.js': 'engine.eval(config.opt("theme")); class R { eval(x = this.opt()) { return x; } }',
            'p.html': '<p>\n</p>\n<script type="module">\n  import "x";\n  const z = eval(opt(() => 1))();\n</script>',
        };
        for (const flags of [[], ['-m'], ['-s']]) {
            const r = inOut('eval-opt', files, ...flags), named = r.log.split('\n').filter(l => /^ +- /.test(l)).map(l => l.trim()).join(' ');
            check(`eval(opt()) ${flags}: named by file and line, with the codemod, and exit 0`, r.status === 0 && named === '- a.js: line 2 - a.js: line 2 - b.js: line 2 - p.html: line 5'
                && /tools\/scripts\/remove-opt\.mjs/.test(r.log), `exit ${r.status}: ${named}`);
            check(`eval(opt()) ${flags}: ${flags.length ? 'nothing after it is lost' : 'the file is the same'}`,
                flags.length ? /alert\(12\);/.test(r.read('a.js')) && r.read('a.js').split('eval(opt(').length === 3 : Object.keys(files).every(f => r.read(f) === files[f]), r.read('a.js'));
        }
    }
    {
        // What opt() makes of a minified function is what it makes of the source: text in, text out
        const { opt } = await import('../../lib/opt.js');
        const of = (text) => { const html = (s, ...v) => [s.raw.join('|'), ...v].join('').replace(/\s+/g, ''); html.contain = (fn) => `[${fn()}]`;
            return new Function('opt', 'html', 'each', `${text}; return f.call({ a: 1, b: { c: 2 }, go() { return "went"; } });`)(opt, html, (l, fn) => l.map(fn)); };
        for (const [name, body] of Object.entries({
            'a function': 'function() { const t = this.a; // why\n return html`\n <p class="x ${t}">\n ${this.b.c /* two */}</p> ${each([1, 2], (i) => html`<i>${i}</i>`)}`; }',
            'an arrow': '() =>\n html`<b on-click="${() => this.a}">${this.a + 1}</b>`',
        })) {
            const src = `const f = eval(opt(${body}))`, r = inOut('eval-opt-min-' + name.replace(/\W+/g, '-'), { 'a.js': src }, '-m');
            check(`eval(opt()) -m: opt() reads the minified text of ${name} as it read the source`, r.status === 0 && of(r.read('a.js')) === of(src), `${r.read('a.js')}`);
        }
    }
    {
        const dir = path.join(tmp, 'remove-opt'), file = path.join(dir, 'a.js');
        fs.mkdirSync(dir);
        const run = (src, ...flags) => { fs.writeFileSync(file, src); const r = spawnSync(process.execPath, [path.join(HERE, 'remove-opt.mjs'), ...flags, dir], { encoding: 'utf8' }); return { status: r.status, log: r.stdout + r.stderr, now: fs.readFileSync(file, 'utf8') }; };
        for (const [name, src, want] of [
            ['a function', 'const a = eval(opt(function() { return html`<p>${this.state.a}</p>`; }));', 'const a = function() { return html`<p>${this.state.a}</p>`; };'],
            ['an arrow, trailing commas', 'const a = eval(opt(() => html`<p>${x}</p>`,\n) , );', 'const a = function() { return html`<p>${x}</p>`; };'],
            ['an arrow over a line break', 'const f = eval(opt(() => x\nin obj));', 'const f = function() { return x\nin obj; };'],
            ['an arrow with a body', 'const a = eval(opt(() => { return 1; /* kept */ }));', 'const a = function() { return 1; /* kept */ };'],
            ['on a prototype, no semicolon', 'A.prototype.template = eval(opt(function() {\n    return html``;\n}))\n\ndefineComponent("a-b", A);', 'A.prototype.template = function() {\n    return html``;\n}\n\ndefineComponent("a-b", A);'],
            ['two in a file, as a property', 'const a = { template: eval(opt(() => 1)) }, b = { template: eval(opt(() => ({ n: 2 }))), };', 'const a = { template: function() { return 1; } }, b = { template: function() { return ({ n: 2 }); }, };'],
        ]) {
            const dry = run(src, '--dry-run'), r = run(src);
            check(`remove-opt: ${name}`, r.status === 0 && r.now === want && dry.status === 0 && dry.now === src, `exit ${r.status}: ${r.now}`);
        }
        // Left for a person: listed with its line, not edited, exit 1
        for (const [name, src] of Object.entries({
            'called at once': 'const z = eval(opt(() => 1))();', 'a name': 'const z = eval(opt(f));', 'an argument': 'run(eval(opt(() => 1)));', 'a statement': 'eval(opt(function() { }));',
            'an operator after it': 'const z = eval(opt(() => 1)) instanceof Function;', 'a ( on the next line': 'const z = eval(opt(() => 1))\n(g)();', 'an optional call': 'const z = eval?.(opt(() => 1));',
            'an optional opt': 'const z = eval(opt?.(() => 1));', 'a parameter': 'const z = eval(opt((x) => x));', 'async': 'const z = eval(opt(async () => 1));', 'a generator': 'const z = eval(opt(function*() { }));',
            'two arguments': 'const z = eval(opt(() => 1, 2));', 'parentheses': 'const z = eval(opt((() => 1)));', 'more in the eval()': 'const z = eval(opt(() => 1) + "");', 'in a ${}': 'const z = `${eval(opt(() => 1))}`;',
            'a name of its own': 'const z = eval(opt(function f() { }));', 'a call on the function': 'const z = eval(opt(function() { }.bind(1)));', 'a default export': 'export default eval(opt(function() { }));',
            'a label': 'label: eval(opt(() => 1));', 'a case': 'switch (1) { case 1: eval(opt(() => 1)); }', 'a comment that would go': 'const z = eval(opt(() => // why\n 1));',
        })) {
            const r = run('\n' + src);
            check(`remove-opt leaves ${name}`, r.status === 1 && r.now === '\n' + src && /^left +\S+a\.js:2$/m.test(r.log), `exit ${r.status}: ${r.log} ${r.now}`);
        }
        const r = run('const a = eval(opt(function(){const b=eval(opt(function(){}));return b;}),);alert(12);');
        check('remove-opt: one inside another is listed, and nothing after it is lost', r.status === 1 && r.now === 'const a = function(){const b=eval(opt(function(){}));return b;};alert(12);' && /a\.js:1: inside another/.test(r.log), `${r.log} ${r.now}`);
        const not = run('engine.eval(config.opt("x")); const s = "eval(opt(f))"; // eval(opt(f))');
        check('remove-opt: other methods of those names, a string and a comment are not a use', not.status === 0 && /0 rewritten, 0 left/.test(not.log), not.log);
    }
    {
        const src = { 'a.mjs': 'with (obj) {}', 'b.js': 'with (obj) {}' }, r = inOut('mjs', src);
        check('an .mjs is checked as a module, a .js also as a script', r.status === 1 && /a\.mjs: SyntaxError/.test(r.log) && !/b\.js: /.test(r.log), `exit ${r.status} ${r.log.slice(-200)}`);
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
    // Which <script> of a page is JavaScript: its comments and excess whitespace go, all else is kept.
    {
        const js = '  const  a  =  1;  // why', built = 'const a = 1;', data = '{"a":  "it\'s"}';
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
            ['a < before a regex', '<script>console.log(1 < /script>/.test(s));</script>'],
            ['strings that look like an end tag', '<script>const s="</scripts>"  + "</script\u00a0x>";</script>', '<script>const s="</scripts>" + "</script\u00a0x>";</script>'],
            ['the first of two type attributes decides', '<script type="text/plain" TYPE="module">const  z  =  1;</script>'],
            ['a classic script in sloppy mode', '<script>var  await = 010; with (Math) { var z = PI; }</script>', '<script>var await = 010; with (Math) { var z = PI; }</script>'],
            ['a name only a module may bind', '<script>const module = 1;</script>'],
            ['a script: line breaks stay, also those a comment held', '<script>\n    // one\n    let x /* a\n b */ ++x\n\n\n    f(`a  b\n\n  ${ 1 }`,   /a  b/)/* c */;g(a/**/in b)\n</script>', '<script>let x\n++x\nf(`a  b\n\n  ${ 1 }`, /a  b/) ;g(a in b)</script>'],
            ['a licence in a script', '<script>/*! (c) */  f( );  /* no */</script>', '<script>/*! (c) */ f( );</script>'],
            ['HTML comment lines in a script', '<script>\n<!-- hide\nf();\n//-->\n</script>', '<script><!-- hide\nf();</script>'],
            ['a <style>: what calc() and a descendant need', '<style>\n  /* x */\n  .a  :hover { width: calc(100% + 1px); }\n</style >', '<style>.a :hover { width: calc(100% + 1px); }</style >'],
            ['a <style> with a > in an attribute', '<style data-x="foo > bar + baz">p  {}</style>', '<style data-x="foo > bar + baz">p {}</style>'],
            ['a script and a <pre> that end their tag with a slash', '<script/>f("a  b");</script><pre/>a  b</pre>'],
            ['text that looks like a placeholder', '<textarea>__HTML_PRESERVE_1__</textarea><pre>abc</pre>'],
            ['a comment goes, whole', '<p>a</p> <!-- <pre> --> <p>b <!-- c --> d</p><pre><!-- e --></pre>', '<p>a</p> <p>b d</p><pre><!-- e --></pre>'],
            ['the space between two elements', '<p><b>a</b> <i>b</i>\n    <u>c</u></p>', '<p><b>a</b> <i>b</i> <u>c</u></p>'],
        ]) {
            const r = inOut('own-' + name.replace(/\W+/g, '-'), { 'p.html': page }, '-m');
            check(`page: ${name}`, r.status === 0 && r.read('p.html') === want, `exit ${r.status}: ${r.read('p.html')}`);
        }
        const css = inOut('css', { 'a.css': '/* x */\n.a :hover,\n.b > .c  { width: calc(100% + 1px);   content: "a  /* b */  c" }\n\n\n.d{margin:1px/**/2px}\n' }, '-m').read('a.css');
        check('a .css file: comments and excess whitespace go, strings and the spaces CSS needs stay', css === '.a :hover,\n.b > .c { width: calc(100% + 1px); content: "a  /* b */  c" }\n.d{margin:1px/**/2px}', css);
        const inline = inOut('tpl-inline', { 'a.js': 'const x = html`<b>a</b> <i>b</i>\n    <u>c</u>`;' }, '-m').read('a.js');
        check('html``: the space between two elements', inline === 'const x=html`<b>a</b> <i>b</i> <u>c</u>`;', inline);
        const tpl = inOut('tpl', { 'a.js': 'const x = html`<b>Total</b> $${n} <textarea>__PRESERVE_1__</textarea> <pre>abc</pre><p title="a > b">} <i></i></p>`, o = { styles: `.a :hover { width: calc(1px  +  2px); }` };' }, '-m').read('a.js');
        check('html`` and styles: in a file: the same', tpl === 'const x=html`<b>Total</b> $${n} <textarea>__PRESERVE_1__</textarea> <pre>abc</pre><p title="a > b">} <i></i></p>`,o={styles:`.a :hover { width: calc(1px + 2px); }`};', tpl);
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
        const disabled = run('--disable', 'c1-capture');
        check('capture lint: --disable c1-capture', disabled.status === 0 && !disabled.stdout.includes('c1-capture'), `exit ${disabled.status}`);
        check('capture lint: an error exits 2, and --strict changes nothing', r.status === 2 && run('--strict').status === 2 && run('--strict').stdout === r.stdout, `exit ${r.status}`);
        const slots = (n) => { const d = path.join(tmp, 'capture-' + n); fs.mkdirSync(d); fs.writeFileSync(path.join(d, 'a.js'), 'class X { template() { const n = this.state.n; return html`${contain(() => html`' + '${n}'.repeat(n) + '`)}`; } }');
            const from = process.hrtime.bigint(), r = spawnSync(process.execPath, [OPT, '-l', '-i', d], { encoding: 'utf8' }); return { ms: Number(process.hrtime.bigint() - from) / 1e6, found: /\[c1-capture\]/.test(r.stdout) }; };
        const few = slots(10), many = slots(8000);
        check('capture lint: 8,000 reads of one name are read in under a second more than ten', few.found && many.found && many.ms - few.ms < 1000, `${few.ms} ms, ${many.ms} ms`);
        const mixed = path.join(tmp, 'capture-mixed');
        fs.mkdirSync(mixed);
        for (const level of ['error', 'warn']) fs.writeFileSync(path.join(mixed, level + '.js'), cases.find(c => c[1].startsWith(level))[2]);
        check('the total counts the files that hold an error', /Total: 1 issue\(s\) in 1 file\(s\)/.test(spawnSync(process.execPath, [OPT, '-l', '-i', mixed], { encoding: 'utf8' }).stdout));
        const warnOnly = path.join(tmp, 'capture-warn');
        fs.mkdirSync(warnOnly);
        fs.writeFileSync(path.join(warnOnly, 'a.js'), cases.find(c => c[1].startsWith('warn'))[2]);
        const shown = spawnSync(process.execPath, [OPT, '-l', '-i', warnOnly], { encoding: 'utf8' });
        const failOn = (...flags) => { const r = spawnSync(process.execPath, [OPT, '-l', '-i', warnOnly, ...flags], { encoding: 'utf8' }); return { status: r.status, log: r.stdout + r.stderr }; };
        const named = failOn('--fail-on', 't5-props, c1-capture'), other = failOn('--fail-on', 't5-props'), typo = failOn('--fail-on', 'c1-captured');
        check('--fail-on c1-capture: a warning fails the run, and is shown as what failed it', named.status === 2 && /✗.*\[c1-capture\]/.test(named.log) && /Total: 1 issue/.test(named.log), `exit ${named.status}`);
        check('--fail-on another check: it does not', other.status === 0 && /⚠.*\[c1-capture\]/.test(other.log), `exit ${other.status}`);
        check('--fail-on a check there is none of: refused', typo.status === 1 && /c1-captured: no such check/.test(typo.log), `exit ${typo.status}`);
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
    const lint = (dir) => {
        const r = spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(FIX, dir)], { encoding: 'utf8' });
        return /No issues found|Total: \d+ issue/.test(r.stdout) ? r.stdout : `Constructor writes: the lint did not finish, exit ${r.status}`;     // no finding is not a pass
    };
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
    }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(`\n${pass} passed, ${fail} failed (${OPT})`);
process.exit(fail ? 1 : 0);
