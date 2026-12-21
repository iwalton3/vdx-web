#!/usr/bin/env node
// tools/optimize.js fixture suite. No server.
//   node tools/scripts/test-optimize.mjs [path/to/optimize.js]
// The optional argument runs the same assertions against another optimizer (e.g. main's), which
// is how each assertion is shown to fail on the code it guards against.
import { spawnSync } from 'child_process';
import { SourceMap } from 'module';
import fs from 'fs'; import path from 'path'; import os from 'os';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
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
    // Names that are no call; a directory's links, other extensions and case
    {
        const dir = path.join(tmp, 'remove-opt-files'), use = 'const a = eval(opt(() => 1));', done = 'const a = function() { return 1; };';
        const put = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
        const codemod = (...args) => { const r = spawnSync(process.execPath, [path.join(HERE, 'remove-opt.mjs'), ...args], { encoding: 'utf8' }); return { status: r.status, log: r.stdout + r.stderr }; };
        const now = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
        put('other/a.js', use); put('app/a.MJS', use); put('app/b.txt', use); put('app/eval.js', 'eval?.name;\n' + use + '\nf(eval(opt?.source)); class R { eval(x = opt(f)) { } }');
        fs.symlinkSync('../other', path.join(dir, 'app/dir')); fs.symlinkSync('../other/a.js', path.join(dir, 'app/file.js')); fs.symlinkSync('nowhere', path.join(dir, 'app/gone.js')); fs.symlinkSync('.', path.join(dir, 'app/loop'));
        const r = codemod(path.join(dir, 'app'));
        check('remove-opt: what is no call is no use (F21), and a link is not followed (F25)', r.status === 0 && now('app/eval.js').includes(done) && now('app/a.MJS') === done && now('other/a.js') === use, r.log);
        const named = codemod(path.join(dir, 'app/b.txt'));
        check('remove-opt: a file named outright is a .js or .mjs too, or said to be skipped (F20)', named.status === 0 && now('app/b.txt') === use && /^skipped .*b\.txt/m.test(named.log), named.log);
        // bytes a tool would not give back
        const latin = Buffer.concat([Buffer.from('// x\n' + use + ' // caf'), Buffer.from([0xe9]), Buffer.from('\n')]);
        put('latin/a.js', latin);
        const l = codemod(path.join(dir, 'latin'));
        check('remove-opt: a file that is not UTF-8 is left, with the line and the command (F24)', l.status === 1 && /a\.js:1: line 2 is not UTF-8.*iconv -f WINDOWS-1252 -t UTF-8/.test(l.log) && fs.readFileSync(path.join(dir, 'latin/a.js')).equals(latin), l.log);
        for (const [name, ...cmd] of [['optimize.js --lint-only', 'optimize.js', '-l', '-i'], ['template-lint.js', 'template-lint.js']]) {
            const t = spawnSync('node', [path.join(path.dirname(OPT), cmd[0]), ...cmd.slice(1), path.join(dir, 'latin')], { encoding: 'utf-8' }), log = t.stdout + t.stderr;
            check(`${name} does not call a file that is not UTF-8 clean`, t.status > 0 && /Line 2: .*t0-scan.*is not UTF-8.*iconv/.test(log), log);
        }
        const bad = Buffer.from([0x61, 0xe9, 0x0a]), utf16 = Buffer.from('a{}', 'utf16le'), good = '\ufeff/* \u00e9 \ud83d\ude00 \ufffd */ a {}';
        for (const flags of [[], ['-m']]) {
            const r = inOut('utf8' + flags.join(''), { 'a.js': latin, 'p.html': bad, 's.css': bad, 'u.css': utf16, 'ok.css': good, 'other.bin': bad }, ...flags);
            const out = (f) => fs.existsSync(path.join(tmp, 'utf8' + flags.join('') + '-out' + flags.join(''), f));
            check(`a source that is not UTF-8 is refused, ${flags.join(' ') || 'no flag'}`, r.status === 1 && ['a.js: line 2', 'p.html: line 1', 's.css: line 1', 'u.css: line 1'].every(w => r.log.includes(w + ' is not UTF-8')) && !out('a.js') && !out('p.html') && !out('s.css') && !out('u.css') && out('ok.css') && out('other.bin'), `exit ${r.status} ${r.log}`);
        }
        const old = '{"version":3,"sources":["old.ts"],"names":[],"mappings":"AAAA"}';
        const maps = inOut('own-map', { 'a.js': 'const x = 1;\n', 'a.js.map': old, 'b.css.map': old, 'c.js.map': old }, '-s');
        check('-s: the map the build writes is not replaced by the one in the input; other maps are copied', maps.status === 0 && JSON.parse(maps.read('a.js.map')).sources.join() !== 'old.ts' && maps.read('b.css.map') === old && maps.read('c.js.map') === old, maps.read('a.js.map'));
        const bundle = fs.readFileSync(path.join(HERE, '../../dist/router.js'), 'utf8'), bundleMap = fs.readFileSync(path.join(HERE, '../../dist/router.js.map'), 'utf8');
        const same = inOut('kept-map', { 'router.js': bundle, 'router.js.map': bundleMap }, '-s');
        check('-s: a bundle the build leaves byte for byte keeps the map that describes it', same.status === 0 && same.read('router.js') === bundle && same.read('router.js.map') === bundleMap, (same.read('router.js.map') || '').slice(0, 80));
        const plain = inOut('own-map', {}, '-m');
        check('-m without -s copies the input map', plain.read('a.js.map') === old, plain.read('a.js.map'));
        const nul = inOut('utf8-nul', { 'a.js': 'export const separator = "\0x";\n'.replace('\\0', '\0'), 'u.js': Buffer.from('export const a = 1;\n', 'utf16le') }, '-m');
        check('a NUL in a string is UTF-8 text; UTF-16 without a mark is still refused', nul.status === 1 && nul.read('a.js') !== null && nul.read('a.js').includes('\0') && nul.read('u.js') === null && /u\.js: line 1 is not UTF-8/.test(nul.log), `exit ${nul.status} ${nul.log}`);
        for (const [tool, ...args] of [['../bundler-esm.js', '-e', path.join(dir, 'latin/a.js'), '-o', path.join(dir, 'out.js')], ['convert-to-class.mjs', path.join(dir, 'latin/a.js')]]) {
            const r = spawnSync(process.execPath, [path.join(HERE, tool), ...args], { encoding: 'utf8' });
            check(`${path.basename(tool)} refuses it too`, r.status === 1 && /line 2 is not UTF-8/.test(r.stdout + r.stderr) && !fs.existsSync(path.join(dir, 'out.js')), r.stdout + r.stderr);
        }
        // the same, where the words the codemod looks for are not in it, and a link named outright
        put('quiet/a.js', Buffer.from('const a = "\u00e9";', 'latin1')); put('quiet/b.js', Buffer.from(use, 'utf16le'));
        const q = codemod('--dry-run', path.join(dir, 'quiet'));
        check('remove-opt: a file that is not UTF-8 is left before its text is searched', q.status === 1 && /a\.js:1: line 1 is not UTF-8/.test(q.log) && /b\.js:1: line 1 is not UTF-8/.test(q.log), q.log);
        const linked = codemod(path.join(dir, 'app/file.js'), path.join(dir, 'app/dir'));
        check('remove-opt: a link named outright is skipped, a file or a directory', linked.status === 0 && now('other/a.js') === use && (linked.log.match(/^skipped .*: a link$/gm) || []).length === 2, linked.log);
        // the bundler's other way in: a module it only minifies
        fs.mkdirSync(path.join(dir, 'fw/lib'), { recursive: true }); fs.mkdirSync(path.join(dir, 'fw/dist'), { recursive: true });
        fs.cpSync(path.join(HERE, '../../lib'), path.join(dir, 'fw/lib'), { recursive: true });
        fs.appendFileSync(path.join(dir, 'fw/lib/router.js'), Buffer.from('\nconst bad = "\u00e9";\n', 'latin1'));
        const whole = spawnSync(process.execPath, [path.join(HERE, '../bundler-esm.js')], { encoding: 'utf8', cwd: path.join(dir, 'fw') });
        check('bundler-esm.js refuses a module it only minifies', whole.status === 1 && /router\.js: line \d+ is not UTF-8/.test(whole.stdout + whole.stderr) && !fs.existsSync(path.join(dir, 'fw/dist/router.js')), (whole.stdout + whole.stderr).slice(-300));
        // what does not parse is not written: the bundle by its own name, a file over the one from the build before
        put('with/in.mjs', 'with ({}) {}');
        const sloppy = spawnSync(process.execPath, [path.join(HERE, '../bundler-esm.js'), '-e', path.join(dir, 'with/in.mjs'), '-o', path.join(dir, 'with/out.mjs')], { encoding: 'utf8' });
        check('bundler-esm.js: an .mjs bundle that parses only as a classic script is refused', sloppy.status === 1 && !fs.existsSync(path.join(dir, 'with/out.mjs')), sloppy.stdout + sloppy.stderr);
        fs.mkdirSync(path.join(tmp, 'keep-out'), { recursive: true }); fs.writeFileSync(path.join(tmp, 'keep-out/a.mjs'), 'ok()');
        const kept = spawnSync(process.execPath, [OPT, '-i', (inOut('keep-in', { 'a.mjs': 'return 1' }), path.join(tmp, 'keep-in')), '-o', path.join(tmp, 'keep-out')], { encoding: 'utf8' });
        check('a file that does not parse is not written over the one that did', kept.status === 1 && fs.readFileSync(path.join(tmp, 'keep-out/a.mjs'), 'utf8') === 'ok()', kept.stdout);
    }
    {
        const { parseError } = await import('../parse-check.js');
        for (const [src, name, ok] of [['return 1;', 'a.js', false], ['with(o){}\nimport("./a.js")', 'a.js', true], ['with(o){}', 'a.MJS', false], ['with(o){}\nimport a from "b"', 'a.js', false], ['#!/usr/bin/env node\nwith(o){}', 'a.js', true], ['export const a = await 1;', 'a.js', true]])
            check(`parses in a browser: ${JSON.stringify(src)} as ${name}: ${ok}`, (parseError(src, name) === null) === ok, parseError(src, name));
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
    // A page is copied as it is, whatever it holds; what its scripts say is read for the eval(opt()) warning only.
    {
        const page = '﻿<!-- a --><!doctype html>\r\n<p title="<!--">x  y</p>\n\n<svg><style/></svg><textarea>A  B</textarea><pre>\n a </pre>'
            + '<style>\n  .a  { }  /* b */ </style><script>\n  // c\n  let  x = "-->";\n</script><script type="application/json">{"a":  "it\'s"}</script><script><!-- it\'s old\nf( );</script>';
        for (const mode of [[], ['-m'], ['-m', '-s']]) {
            const r = inOut('page' + mode.join(''), { 'p.html': page }, ...mode);
            check(`a page is written as it is, ${mode.join(' ') || 'no flag'}`, r.status === 0 && r.read('p.html') === page, `exit ${r.status}: ${r.log} ${r.read('p.html')}`);
        }
        const call = 'const a = eval(opt(() => 1));';
        for (const [open, named, close = ''] of [['<script>', true], ['<script type=module>', true], ['<script type="">', true], ['<SCRIPT TYPE="Module">', true], ['<script data-type="json">', true], ['<script data-src="x">', true],
            ['<script data-note="a > b">', true], ['<script>const s = "</scripts>";', true], ['<pre><script>', true, '</pre>'], ['<code>\n<script>', true, '</code>'],
            ['<script type="text/plain">', false], ['<script type=text/html>', false], ['<script type="application/json">', false], ['<script src="x.js">', false], ['<script type="text/plain" TYPE="module">', false]]) {
            const r = inOut('page' + open.replace(/\W+/g, '-') + named, { 'p.html': `\n${open}${call}</script>${close}` }, '-m');
            check(`eval(opt()) after ${JSON.stringify(open)} is ${named ? 'named' : 'no script\'s'}`, r.status === 0 && new RegExp(`p\\.html: line ${open.includes('\n') ? 3 : 2}\\b`).test(r.log) === named, `exit ${r.status}: ${r.log}`);
        }
        const css = inOut('css', { 'a.css': '/* x */\n.a :hover,\n.b > .c  { width: calc(100% + 1px);   content: "a  /* b */  c" }\n\n\n.d{margin:1px/**/2px}\n' }, '-m').read('a.css');
        check('a .css file: comments and excess whitespace go, strings and the spaces CSS needs stay', css === '.a :hover,\n.b > .c { width: calc(100% + 1px); content: "a  /* b */  c" }\n.d{margin:1px/**/2px}', css);
        for (const [name, from, to] of [
            ['a hexadecimal escape ends at one space (F12)', '.\\31  a  {color:red}', '.\\31  a {color:red}'],
            ['a comment straight after a hexadecimal escape: a space ends the escape, one is the combinator', '.\\31/* digit */ a { color: red }', '.\\31  a { color: red }'],
            ['a comment and a line break after one', '.\\31/* x */\n  a{}', '.\\31 \na{}'],
            ['a comment alone after one stays', '.\\31/**/a{}', '.\\31/**/a{}'],
            ['an escaped quote opens no string', '.a\\"  b  {}  .c\\"  d {}', '.a\\" b {} .c\\" d {}'],
            ['a string continued over a CR LF (F15)', 'a::after{content:"one\\\r\n  two"}  b{}', 'a::after{content:"one\\\r\n  two"} b{}'],
            ['an unquoted url() is left whole: /* in it opens no comment', 'a{background:url(/png/*/foo.png)}  b{color:red}  /* note */  c{background:URL( a  b.png )}', 'a{background:url(/png/*/foo.png)} b{color:red} c{background:URL( a  b.png )}'],
            ['a quoted url() is a string as before', 'a{background:url(  "a  /* b.png"  )}', 'a{background:url( "a  /* b.png" )}'],
            ['a licence stays (F57)', '/*! (c)  x */\n\n/* y */a  {}', '/*! (c)  x */\na {}'],
            ['a nonbreaking space at the end is no whitespace', '  a{}\u00a0 ', 'a{}\u00a0'],
        ]) {
            const got = inOut('css-' + name.replace(/\W+/g, '-'), { 'a.css': from }, '-m').read('a.css');
            check(`a .css file: ${name}`, got === to, JSON.stringify(got));
        }
        const joined = inOut('css-embedded-joined', { 'a.js': 'const o = { styles: `.card ` + ".title {color:red}" }, p = { styles: `  .a  { }  ` };' }, '-m').read('a.js');
        check('styles: a template that is only part of the value is left as written; one that is the whole is trimmed', joined === 'const o={styles:`.card `+".title {color:red}"},p={styles:`.a { }`};', joined);
        const escaped = 'const o = { styles: `.\\\\31  a  { }  [title=\\"A  B\\"]  { }` }, p = { styles: `.b  { }` };';
        const kept = inOut('css-embedded-escape', { 'a.js': escaped }, '-m').read('a.js');
        check('styles: with a backslash in it is left as written, one without is not', kept === 'const o={styles:`.\\\\31  a  { }  [title=\\"A  B\\"]  { }`},p={styles:`.b { }`};', kept);
        const inline = inOut('tpl-inline', { 'a.js': 'const x = html`<b>a</b> <i>b</i>\n    <u>c</u>`;' }, '-m').read('a.js');
        check('html``: the space between two elements', inline === 'const x=html`<b>a</b> <i>b</i>\n<u>c</u>`;', inline);
        const advice = inOut('tpl-advice', { 'a.js': 'const x = html`<p>  <!-- ${a} -->  <b  x>  </b></p>`;' }, '-m');
        check('html``: the build prints none of the template parser\'s advice', advice.status === 0 && !/\[html\]/.test(advice.log), advice.log.slice(0, 300));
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
        // read once per use it took 4.7 s; the better of two runs, as a busy machine can stall one
        const few = slots(10), two = [slots(8000), slots(8001)], ms = Math.min(...two.map(r => r.ms)) - few.ms;
        check('capture lint: what a contain() reads is worked out once, not per use of a name', few.found && two.every(r => r.found) && ms < 3000, `${ms} ms`);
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
        for (const none of [['--fail-on', ''], ['--fail-on'], ['--fail-on', 't5-props,']]) {
            const r = failOn(...none);
            check(`${JSON.stringify(none)}: refused, as an unset variable gives it (F37)`, r.status === 1 && /\(empty\): no such check/.test(r.log), `exit ${r.status}`);
        }
        const clean = failOn('--disable', 'c1-capture');
        check('the last line says what the run found (F39)', /No issues found that fail the run/.test(shown.stdout) && /No issues found(?! that)/.test(clean.log), shown.stdout.slice(-200));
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
    // c3-linked-marker: a linked()/debounced() marker anywhere but a top-level key of the initial state
    // renders as [object Object]; a warning per misplaced marker, none on the installed or standalone forms
    {
        const m = lint('linked-marker/misplaced');
        const at = [...m.matchAll(/Line (\d+): \[c3-linked-marker\] (\w+)\(\) ([^:]+):/g)].map(x => `${x[1]} ${x[2]} ${x[3]}`);
        check('c3-linked-marker: each misplaced marker reports, the suppressed one does not', JSON.stringify(at) === JSON.stringify([
            '11 linked written to this.state after construction', '21 linked nested in the initial state',
            '28 linked in a createStore({...}) argument', '37 linked written to this.state after construction',
            '56 debounced nested in the initial state', '66 debounced written to this.state after construction',
            '75 linked nested in the state data() returns']), JSON.stringify(at));
        check('c3-linked-marker: a warning - the constructor-write error is what fails the run', /Line 48: \[D\] Constructor writes linked field "q"/.test(m) && /7 warning\(s\)/.test(m), m.slice(-400));
        const l = lint('linked-marker/legal');
        check('c3-linked-marker: top-level keys, a variable, the constructor and what it calls, and the standalone form are clean', /No issues found/.test(l) && !/c3-linked-marker/.test(l), l.slice(0, 400));
        const f = spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(FIX, 'linked-marker/legal'), '--fail-on', 'c3-linked-marker'], { encoding: 'utf8' });
        check('c3-linked-marker: --fail-on accepts its id', f.status === 0, `exit ${f.status} ${f.stderr}`);
    }
    const s = lint('tc-shadow');
    check('TcShadow: a class field shadowing a prop reports in a named class and in an anonymous one', /anon\.js[\s\S]*?\[x-foo\] Class field "title" shadows/.test(s) && /named\.js[\s\S]*?\[FooNamed\] Class field "title" shadows/.test(s), s.slice(0, 600));
    check('t13 through the optimizer: a flag of an anonymous class reports', /anon\.js[\s\S]*?\[t13-bool-false\] on="false"/.test(s), s.slice(0, 600));
    // A name the framework keeps on the element (tools/internal-names.js), one fixture per shape: a
    // warning, so exit 0 unless --fail-on names it
    {
        const r = spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(FIX, 'internal-names/hit')], { encoding: 'utf8' });
        const o = r.stdout;
        const hit = (file, line, what) => new RegExp(file + '[\\s\\S]*?Line ' + line + ': \\[c2-internal-name\\] \\[[^\\]]+\\] ' + what + ' uses a name the framework keeps').test(o);
        check('c2-internal-name: a static props key', hit('static-prop\\.js', 3, 'Prop "_isMounted"'), o.slice(0, 900));
        check('c2-internal-name: an options-format props key', hit('options-prop\\.js', 3, 'Prop "_ready"'), o.slice(0, 900));
        check('c2-internal-name: a class field', hit('class-field\\.js', 3, 'Class field "_hasRenderError"'), o.slice(0, 900));
        check('c2-internal-name: this.<name> = and ??= in the class body', hit('this-write\\.js', 3, 'Write to "_isMounted"') && hit('this-write\\.js', 5, 'Write to "_cleanups"'), o.slice(0, 900));
        check('c2-internal-name: a warning, exit 0', r.status === 0 && (o.match(/\[c2-internal-name\]/g) || []).length === 5, `exit ${r.status}`);
        const f = spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(FIX, 'internal-names/hit'), '--fail-on', 'c2-internal-name'], { encoding: 'utf8' });
        check('c2-internal-name: --fail-on makes it fail the run', f.status === 2 && /\[c2-internal-name\]/.test(f.stdout), `exit ${f.status} ${(f.stderr || '').slice(0, 200)}`);
        const c = spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(FIX, 'internal-names/clean')], { encoding: 'utf8' });
        check('c2-internal-name: an own name, a read, a comparison, a class that is no component, a string, a comment: clean',
            c.status === 0 && /No issues found/.test(c.stdout) && !/c2-internal-name/.test(c.stdout), c.stdout.slice(0, 600));
        // The framework's own code, lib/ and the bundles apps vendor (and lint with the app), says nothing
        for (const dir of ['lib', 'dist']) {
            const own = spawnSync(process.execPath, [OPT, '--lint-only', '-i', path.join(path.dirname(OPT), '..', dir)], { encoding: 'utf8' });
            check(`c2-internal-name: ${dir}/ itself is clean`, !/c2-internal-name/.test(own.stdout), own.stdout.match(/.*c2-internal-name.*/)?.[0] || '');
        }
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
