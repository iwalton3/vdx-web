#!/usr/bin/env node
// tools/js-tokens.js: the shapes context decides, the line-break flag, and the refusals.
//   node tools/scripts/test-js-tokens.mjs
// Node only. The wide check is tools/scripts/oracle-js-tokens.mjs (needs TypeScript, dev-time).
import { tokenize, allTokens, templates, TokenizeError, minify, rewriteEmbedded, cooked } from '../js-tokens.js';
import { htmlParse } from '../../lib/core/html-parser.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

let pass = 0, fail = 0;
const row = (name, ok, detail = '') => { if (ok) pass++; else { fail++; console.log(`FAIL ${name}${detail ? ': ' + detail : ''}`); } };
const kinds = (src) => [...allTokens(tokenize(src))].filter(t => t.t !== 'tpl').map(t => t.t === 're' ? 're' : t.t === 'p' ? src.slice(t.s, t.e) : t.t).join(' ');
const count = (src, kind) => [...allTokens(tokenize(src))].filter(t => t.t === kind).length;

// [name, source, regex literals expected]. Every row has a '/' whose reading the context decides.
const RE_ROWS = [
    // gap 1: function expression / declaration
    ['function expression then /', 'x = function(){}/2/1', 0],
    ['generator expression then /', 'x = function*(){}/2/1', 0],
    ['async function expression then /', 'x = async function(){}/2/1', 0],
    ['function expression as argument then /', 'f(function(){}/2/1)', 0],
    ['function declaration then regex', 'function f(){}\n/re/g.test(s)', 1],
    ['async function declaration then regex', 'async function f(){}\n/re/g.test(s)', 1],
    ['export default function then regex', 'export default function(){}\n/re/g.test(s)', 1],
    ['function declaration after a statement by ASI', 'x\nfunction f(){}\n/re/g.test(s)', 1],
    ['block then regex', 'if (a) {}\n/re/g.test(s)', 1],
    ['arrow body then regex', 'x = () => {}\n/re/g.test(s)', 1],
    ['method body is not an operand', 'x = { m() {} }/2/1', 0],
    ['key named function', 'x = { function: 1, a: {} }/2/1', 0],
    // gap 2: class expression / declaration
    ['class expression then /', 'x = class{}/2/1', 0],
    ['named class expression with extends then /', 'x = class A extends f({}) {}/2/1', 0],
    ['class declaration then regex', 'class A {}\n/re/g.test(s)', 1],
    ['export default class then regex', 'export default class {}\n/re/g.test(s)', 1],
    ['key named class', 'x = { class: 1, style: {} }/2/1', 0],
    // gap 3: of / await / yield as identifiers
    ['of as identifier', 'var of = 4; of / 2 / 1', 0],
    ['of as property', 'x.of / 2 / 1', 0],
    ['of as property after a number', '1..of / 2 / 1', 0],
    ['of as property past a comment', 'x?./**/of / 2 / 1', 0],
    ['of in a for head', 'for (const m of /a/g.exec(s)) {}', 1],
    ['of as identifier inside a for-of head', 'for (const m of [of / 2 / 1]) {}', 0],
    ['await as identifier in a plain function', 'function f(await) { return await / 2 / 1 }', 0],
    ['await in an async function', 'async function f() { return await /re/g.test(s) }', 1],
    ['await in an async arrow with a block', 'x = async () => { await /re/g.test(s) }', 1],
    ['await in an async arrow expression', 'function f() { return async t => await /re/g.test(t) }', 1],
    ['await in an async method', 'x = { async m() { await /re/g.test(s) } }', 1],
    ['await at module top level', 'await /re/g.test(s)', 1],
    ['await as identifier in a plain function inside an async one', 'async function f() { function g(await) { return await / 2 / 1 } }', 0],
    ['yield as identifier in a plain function', 'function f(yield) { return yield / 2 / 1 }', 0],
    ['yield in a generator', 'function* f() { yield /re/g }', 1],
    ['yield in a generator method', 'x = { *m() { yield /re/g } }', 1],
    ['yield in a computed generator method', 'x = { *[Symbol.iterator]() { yield /re/g } }', 1],
    ['yield in a class generator method', 'class A { static async *m() { yield /re/g } }', 1],
    // context reaches a ${}
    ['await as identifier inside ${}', 'function f(await) { return `${await / 2 / 1}` }', 0],
    ['await keyword inside ${}', 'async function f() { return `${await /re/g.test(s)}` }', 1],
    ['yield keyword inside ${}', 'function* f() { return `${yield /re/g}` }', 1],
    // the rest of the rule
    ['regex after an if head', 'if (a) /re/g.test(s)', 1],
    ['divide after a call', 'f(a) / 2 / 1', 0],
    ['divide after postfix ++', 'n++ / 2 / 1', 0],
    ['regex after prefix ++ on a new line', 'a\n++/re/g.lastIndex', 1],
    ['divide after a decimal point and a line break', '1.\n/ 2 / 1', 0],
    ['regex after return on the line after a decimal point', 'function f() { 1.\nreturn /re`x`/ }', 1],
    ['divide after an object literal', 'x = {} / 2 / 1', 0],
    ['divide after a ternary-else object literal', 'x = c ? a : {} / 2 / 1', 0],
    ['regex after a case block whose test is a ternary', 'switch (a) { case c ? 1 : 2: {} /re/g.test(s) }', 1],
    ['regex after a labelled block', 'lbl: {}\n/re/g.test(s)', 1],
    ['an object at the start of a ${} divides', 'x = `${{} / 2 / 1}`', 0],
    ['two divisions around a template inside ${} are not one regex', 'x = `${{} / html`<i>` / 2}`', 0],
    ['regex after export default', 'export default /a  b/g', 1],
    ['a binding named of, then the for-of operator', 'for (const of of /a  b/.source) {}', 1],
    ['a destructured const binding, then the for-of operator', 'for (const {length} of /[}]/.source) {}', 1],
    ['a destructured let binding, then the for-of operator', 'for (let {length} of /[}]/.source) {}', 1],
    ['a destructured var binding, then the for-of operator', 'for (var {length} of /[}]/.source) {}', 1],
    ['await as identifier after a concise async arrow', 'function f(await) { const a = async () => 0; return await / 2 / 1 }', 0],
    ['await as identifier after a concise async arrow argument', 'function f(await) { g(async () => 0, await / 2 / 1) }', 0],
    ['yield as identifier inside a concise arrow in a generator', 'function* f() { const a = () => yield / 2 / 1 }', 0],
    ['await keyword on the line after a concise arrow, no semicolon', 'async function f(s) { const g = x => x\nreturn await /a  b/g.test(s) }', 1],
    ['yield keyword on the line after a concise arrow, no semicolon', 'function* h() { const g = x => x\nyield /re/g }', 1],
    ['top-level await on the line after a concise arrow, no semicolon', 'const g = x => x\nawait /re/g.test(s)', 1],
    ['await as identifier on the line after a concise async arrow, no semicolon', 'function f(await) { const a = async () => 0\nreturn await / 2 / 1 }', 0],
    ['a concise arrow body that continues on the next line', 'function* f() { const a = () => 1 +\n  yield / 2 / 1 }', 0],
    ['yield keyword after a concise arrow in a generator', 'function* f() { const a = () => 0; yield /re/g }', 1],
    ['a function expression at the start of a ${} divides', 'x = `${function(){} / 2 / 1}`', 0],
    ['a class expression at the start of a ${} divides', 'x = `${class{} / 2 / 1}`', 0],
    ['a block on the line after return, then a regex statement', 'function f() { if (s) return\n{} /a  b/.test(t) }', 1],
    ['a regex statement on the line after break', 'for (;;) { if (i) break\n/a  b/.test(t) }', 1],
    ['a regex statement on the line after continue', 'for (;;) { if (i) continue\n/a  b/.test(t) }', 1],
    ['an object after return on the same line still divides', 'function f() { return {} / 2 / 1 }', 0],
    ['a function declaration on the line after break', 'x: { break x\nfunction g(){}\n/re/g.test(s) }', 1],
    ['regex with a slash in a class', 'x = /[/]\\//.test(s)', 1],
];
for (const [name, src, want] of RE_ROWS) {
    let got; try { got = count(src, 're'); } catch (e) { got = e.message; }
    row(name, got === want, `${JSON.stringify(src)} -> regex ${got}, want ${want}`);
}

// gap 4: a tag separated from its backtick. [name, source, tags of every template in order]
const TAG_ROWS = [
    ['adjacent tag', 'html`a`', ['html']],
    ['tag then block comment', 'html/* c */`a`', ['html']],
    ['tag then line comment and newline', 'html // c\n`a`', ['html']],
    ['tag then newline', 'html\n  `a`', ['html']],
    ['member tag', 'x.html`a`', ['']],
    ['call tag', 'f()`a`', ['']],
    ['template tagged by a template', 'html`a``b`', ['html', '']],
    ['return is not a tag', 'function f() { return `a` }', [null]],
    ['return then comment is not a tag', 'function f() { return/* c */`a` }', [null]],
    ['typeof is not a tag', 'typeof `a`', [null]],
    ['nested, outermost first', 'html`a${css /* c */ `b`}${`c`}`', ['html', 'css', null]],
];
for (const [name, src, want] of TAG_ROWS) {
    let got; try { got = [...templates(tokenize(src))].map(t => t.tag); } catch (e) { got = e.message; }
    row(name, JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(src)} -> ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}
{
    const src = 'x = html /* c */ `a${1}b`';
    const t = [...templates(tokenize(src))][0];
    row('tagStart is the tag token', t.tagStart === 4 && src.slice(t.tagStart, t.tagStart + 4) === 'html');
    row('quasis and exprs are offsets', src.slice(t.quasis[0].s, t.quasis[0].e) === 'a' && src.slice(t.quasis[1].s, t.quasis[1].e) === 'b'
        && src.slice(t.exprs[0].s, t.exprs[0].e) === '1' && src[t.exprs[0].e] === '}');
}

// nl: [name, source, the texts of the tokens flagged nl]
const NL_ROWS = [
    ['none on one line', 'x /* c */ ++y;', []],
    ['in whitespace', 'x\n++y', ['++']],
    ['inside a block comment', 'x /*\n*/ ++y', ['++']],
    ['ending a line comment', 'x // c\n++y', ['++']],
    ['CRLF', 'x\r\ny', ['y']],
    ['a lone CR', 'x\ry', ['y']],
    ['U+2028 and U+2029', 'x\u2028y\u2029z', ['y', 'z']],
    ['U+2028 inside a block comment', 'x /*\u2028*/ y', ['y']],
    ['first token of the file', '\nx', ['x']],
    ['first token of a ${} counts from the ${', 'a\n`${b}${\nc}${ /*\n*/ d}`', ['`', 'c', 'd']],
    ['a break inside a template is not a break before the next token', '`a\nb` + c', []],
    ['a break inside a string continuation is not one either', "'a\\\nb' + c", []],
];
for (const [name, src, want] of NL_ROWS) {
    let got; try { got = [...allTokens(tokenize(src))].filter(t => t.nl).map(t => src.slice(t.s, t.t === 'tpl' ? t.s + 1 : t.e)); } catch (e) { got = e.message; }
    row('nl ' + name, JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(src)} -> ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}
{
    const toks = tokenize('x /*\n*/ // d\n++y', { comments: true });
    row('comments option keeps comment tokens', toks.map(t => t.t).join(' ') === 'id com com p id');
    row('a comment token carries nl since the last significant token', toks[1].nl === false && toks[2].nl === true && toks[3].nl === true);
    row('comments are left out by default', tokenize('x /* c */ y // d').length === 2);
}

// kinds and spans
row('punctuators are longest-match', kinds('a >>>= b ?? c?.d ?.5 : e ** f') === 'id >>>= id ?? id ?. id ? num : id ** id');
row('numbers', kinds('0x1Fn + 1_000n + .5e-3 + 1..x + 08.5') === 'num + num + num + num . id + num');
row('an identifier outside the BMP is one token', (() => { try { const s = 'const \u{10400}\u{10428} = 1'; const t = tokenize(s); return t.length === 4 && t[1].t === 'id' && t[1].e - t[1].s === 4; } catch { return false; } })());
row('body: a `{` after `)` is a method body in a class or an object literal, a block elsewhere',
    !tokenize('(1)\n{}')[3].body && !tokenize('function f() { (1)\n{} }')[8].body && tokenize('class A { m() {} }')[6].body === true && tokenize('x = { m() {} }')[6].body === true);
row('private names and a hashbang', kinds('#!/usr/bin/env node\nclass A { #x = 1; f() { return #x in this } }').startsWith('id id { id = num ;'));

// refusals: never a guess
const REFUSE = [
    ['unterminated string', 'x = "abc'],
    ['string broken by a newline', 'x = "abc\ny"'],
    ['unterminated template', 'x = `abc'],
    ['unterminated ${', 'x = `a${b`'],
    ['unterminated block comment', 'x /* abc'],
    ['unterminated regex', 'x = /abc'],
    ['regex broken by a newline', 'x = /abc\n/'],
    ['unclosed bracket', 'f(a, [b)'],
    ['unbalanced close', 'a) + b'],
    ['unclosed brace', 'function f() { if (a) {'],
    ['an unexpected character', 'a \u0001 b'],
];
for (const [name, src] of REFUSE) {
    let err = null; try { tokenize(src); } catch (e) { err = e; }
    row('refuses ' + name, err instanceof TokenizeError && Number.isInteger(err.pos), err ? String(err.message) : 'did not throw');
}

// minify(): under every line-break rule the output must BEHAVE as the source does. Each row is a
// function body; it is run before and after.
const run = (body) => { try { return JSON.stringify(new Function(body)()); } catch (e) { return 'throws ' + e.constructor.name; } };
const MIN_ROWS = [
    ['return then a line break', "function f() { return\n 'changed' }\nreturn [f()]"],
    ['return then a line break, inside ${}', "return `${(() => { return\n 'changed' })()}`"],
    ['statements separated by a line break only', "let a = 1\nlet b = 2\nreturn a + b"],
    ['the same inside ${}', "return `${(() => { let x = 1\nlet y = 2\nreturn x + y })()}`"],
    ['prefix ++ on the next line', "let x = 0, y = 0\nx\n++y\nreturn [x, y]"],
    ['prefix ++ after a break inside a block comment', "let x = 0, y = 0;\nx /*\n*/ ++y;\nreturn [x, y]"],
    ['prefix ++ after a line comment', "let x = 0, y = 0;\nx // c\n++y;\nreturn [x, y]"],
    ['a break carried by a comment between statements', "let a = 1 /* c\n*/ let b = 2\nreturn a + b"],
    ['a string statement after an assignment', "let a, b = 1\na = b\n'x'.length\nreturn a"],
    ['a ! statement after a call', "let n = 0; const foo = () => 1, d = () => { n++ }\nfoo()\n!n && d()\nreturn n"],
    ['a statement after a ternary-else object literal', "let c = 0, a = 1, n = 0; const foo = () => { n++ }\nlet v = c ? a : { k: 1 }\nfoo()\nreturn [v.k, n]"],
    ['a block after an assignment', "let a, b = 1, n = 0\na = b\n{ n++ }\nreturn [a, n]"],
    ['class fields ending in } ] ` and a quote', "class A { a = {}\n b = []\n c = `t`\n d = 'q'\n e = () => {}\n f = 1\n static g = 2\n m() { return 3 } }\nreturn Object.keys(new A()).join()"],
    ['a call on the next line still continues the expression', "const f = (x) => (y) => x + y\nconst r = f(1)\n(2)\nreturn r"],
    ['a licence comment after return adds no line break', "return /*!L*/ 7"],
    ['a line break before a licence comment after return stays, inside ${} too', "return `${(() => { return\n/*!L*/ 7 })()}`"],
    ['a licence comment after a division is not a line comment', "return 2 / /*!L*/ 2"],
    ['return then a line break then ++', "let x = 0; return\n++x"],
    ['a block on the line after a parenthesised expression', "(1)\n{}"],
    ['a parenthesis on the line after an arrow body', "let f = () => {}\n(1)"],
    ['a bracket on the line after a declaration', "let x\n[1]"],
    ['a parenthesis on the line after a postfix ++', "let x = 1; x++\n(2)"],
    ['an object at the start of a ${}', "return `${{} / 2}`"],
    ['a binding named of in a for-of over a regex source', "let n = 0; for (const of of /a  b/.source) n++; return n"],
    ['a destructured binding in a for-of over a regex source', "let n = 0; for (const {length} of /a  }/.source) n += length; return n"],
    ['< ! -- is not the HTML comment opener', "let a = 1, b = 2; return a <! --b"],
    ['a classic script HTML comment still ends at its line break', "<!--\nreturn 1"],
    ['whitespace inside <pre> in an html`` template', "const html = (s) => s[0]; return html`<pre>a  b</pre><textarea>\n c  d</textarea>`"],
    ['a block and a regex statement on the lines after return', "let s = 0; function f() { if (s) return\n{} /a  b/.test('a  b') && (s = 1) } f(); return s"],
    ['a regex statement on the line after break', "let s = 0; for (let i = 0; i < 1; i++) { if (i) break\n/a  b/.test('a  b') && (s = 1) } return s"],
    ['a regex statement on the line after continue', "let s = 0; for (let i = 0; i < 1; i++) { if (i) continue\n/a  b/.test('a  b') && (s = 1) } return s"],
    ['a + +b is not a++b', "let a = 1, b = 2; const r = a + +b; return [r, a, b]"],
    ['a - -b is not a--b', "let a = 1, b = 2; const r = a - -b; return [r, a, b]"],
    ['a + ++b is not a++ +b', "let a = 1, b = 2; const r = a + ++b; return [r, a, b]"],
    ['division by a regex is not a comment', "const r = 6 / /2/.source; return r"],
    ['a number then a member dot', "return 1 .toFixed(1)"],
    ['a regex then a keyword operator', "return /a/ instanceof RegExp"],
    ['a comment as the only thing between two words', "const o = { a: 1 }; return 'a'/**/in/**/o"],
    ['a regex holding a quote and a comment opener', "return /'\\/\\//.source + /[/*]/.source"],
    ['html`` static whitespace collapses, ${} code does not lose its strings', "const html = (s, ...v) => s.raw.join('|') + v.join('|'); return html`<p>\n   a   ${'x   y'}  b\n</p>\n`"],
];
for (const [name, body] of MIN_ROWS) {
    const want = run(body);
    let got, out;
    try { out = minify(body); got = run(out); } catch (e) { got = 'minify threw ' + e.message; }
    // the html`` row changes template text by design (whitespace), so it is pinned separately
    const expected = name.startsWith('html``') ? JSON.stringify('<p>\na | b\n</p>\nx   y') : want;
    row(`minify ${name}`, got === expected, `source gives ${expected}, output ${JSON.stringify(out)} gives ${got}`);
}
{
    const src = "class A {\n  m() {}\n  n() {}\n}\nif (a) {\n  b()\n}\nc()\n";
    const lines = minify(src).split('\n').length - 1;
    row('minify: a break between a } and a name is kept, the others go', lines === 3, `${lines} breaks`);
    const marks = []; let out = '';
    minify('const a = 12 + `x${b}`;', { emit: (s) => { out += s; }, mark: (o, n) => marks.push(n === null ? o : n) });
    row('minify: emit receives the output, mark names identifier runs, marks template text, and not ${} code',
        out === 'const a=12+`x${b}`;' && JSON.stringify(marks) === JSON.stringify(['const', 'a', 8, 10, 11, 13, 15, 16, 17, 22]), JSON.stringify([out, marks]));
    row('minify: whitespace between the attributes of a <textarea> tag is not its content',
        minify('x = html`<textarea\n   a="1"\n   b="${c}"\n>  keep  </textarea>  <p>`') === 'x=html`<textarea a="1" b="${c}">  keep  </textarea> <p>`', minify('x = html`<textarea\n   a="1"\n   b="${c}"\n>  keep  </textarea>  <p>`'));
    row('minify: a licence comment and a hashbang stay', minify('#!/usr/bin/env node\n/*! (c) */ a /* b */ = 1') === '#!/usr/bin/env node\n/*! (c) */\na=1');
    let err = null; try { minify('a = `x${'); } catch (e) { err = e; }
    row('minify refuses what the tokenizer refuses', err instanceof TokenizeError);
}

// The text of an html`` template, through minify(): [name, source, output]; no output: as written. An edit is made only
// where lib/core/html-parser.js reads the same from the result.
{
    const NB = ' ';
    const tpl = (name, src, want = src, tag = 'html') => { const got = minify(`x=${tag}\`` + src + '`').slice(3 + tag.length, -1); row(`template: ${name}`, got === want, got); };
    tpl('a run becomes one character, a line break if it held one', '<p>  a   b\n\n  c </p>', '<p> a b\nc </p>');
    tpl('a nonbreaking space is text (F53)', `<p>10${NB}${NB}000  ${NB}</p>`, `<p>10${NB}${NB}000 ${NB}</p>`);
    tpl('an attribute value is kept, the space around it is not (F13)', '<a  title="a  b\n c"\n  x = \'<!--\'  data-y=a  >  -->', '<a title="a  b\n c" x = \'<!--\' data-y=a> -->');
    tpl('a comment goes, with what it holds', '<p>a</p><!-- <pre>  x --><i  a>x</i>  <!-- c  d -->', '<p>a</p><i a>x</i> ');
    tpl('a comment between two texts stays: without it they are one child, not two', '<x-count>a<!--note-->b</x-count>  <p>\n  <!-- c -->\n  <b>x</b></p>', '<x-count>a<!--note-->b</x-count> <p>\n<!-- c -->\n<b>x</b></p>');
    tpl('a comment whose going would make a ${} stays', '<p>$<!-- -->{price}  x</p>', '<p>$<!-- -->{price} x</p>');
    tpl('the same in a nested template', '${html`<p>$<!-- -->{price}  x</p>`}', '${html`<p>$<!-- -->{price} x</p>`}');
    tpl('a comment whose going would make an escape JavaScript refuses stays', '<p>\\0<!--x-->1  x</p>', '<p>\\0<!--x-->1 x</p>');
    tpl('an escape is read as JavaScript reads it: \\X is an X', '\\X3c!-- <input value=\\x22a  b\\x22> -->');
    row('cooked() runs nothing of what it reads', cooked(['a${globalThis.cookedRan = 1}b']) === null && cooked(['a`; globalThis.cookedRan = 1; `']) === null && globalThis.cookedRan === undefined);
    row('cooked(): the texts as the tag is handed them; null for what is not one template',
        JSON.stringify([cooked(['a\\n', '\\x3cb\\u{3e}\\\r\nc']), cooked(['a${', 'b']), cooked(['a`+x+`']), cooked(['\\01']), cooked(['a\\', 'b'])]) === JSON.stringify([['a\n', '<b>c'], null, null, null, null]),
        JSON.stringify([cooked(['a\\n', '\\x3cb\\u{3e}\\\r\nc']), cooked(['a${', 'b']), cooked(['a`+x+`']), cooked(['\\01']), cooked(['a\\', 'b'])]));
    tpl('pre, code, textarea, title, style are kept, with what they hold',
        '<pre>  a <b  x>  </b></pre> <code> a  b </code> <textarea>  <p>  <!-- c --></textarea>  <title> a  b </title> <style>a  b</style>',
        '<pre>  a <b  x>  </b></pre> <code> a  b </code> <textarea>  <p>  <!-- c --></textarea> <title> a  b </title> <style>a  b</style>');
    tpl('a tag, a value and a <pre> cut by ${} (F55)', '<pre  class="a  ${b}  c"  >  x  ${y}  z  </pre>  <i  a="${b}"  c=${d}  e></i>', '<pre class="a  ${b}  c">  x  ${y}  z  </pre> <i a="${b}" c=${d} e></i>');
    // a template written directly in the ${} of another's <pre>/<textarea>/<style> is that element's text
    tpl('a template in a <pre>\'s ${} keeps its whitespace', '<pre>${html`<b>x    y</b>`}</pre>  x', '<pre>${html`<b>x    y</b>`}</pre> x');
    tpl('a template in a <textarea>\'s ${} keeps its whitespace', '<textarea>${html`first    last`}</textarea>  x', '<textarea>${html`first    last`}</textarea> x');
    tpl('a template in a <style>\'s ${} keeps its whitespace', '<style>${html`[title="A  B"] { color: red }`}</style>');
    tpl('deeper in that ${} too: a row of an each() in a <pre>', '<pre>${each(r, x => html`<i>${x}   a</i>`)}</pre>', '<pre>${each(r,x=>html`<i>${x}   a</i>`)}</pre>');
    // which element holds a ${} is read from the cooked text, as the comparison reads it (C11): a JS escape in the tag
    tpl('an escaped form feed in a <pre> tag: the ${} is still the <pre>\'s', '<pre\\fclass=x>${html`A   B`}</pre>');
    tpl('an escaped letter in the tag name: <p\\x72e> is a <pre>', '<p\\x72e>${html`A   B`}</pre>');
    tpl('a quoted </pre> inside a <pre> closes nothing, escaped', '<pre><span title="\\x3c/pre>">ok</span>${html`A   B`}</pre>');
    tpl('... and written plainly', '<pre><span title="</pre>">ok</span>${html`A   B`}</pre>');
    tpl('... and in <code>', "<code><i title='</code>'>ok</i>${html`A   B`}</code>");
    tpl('control: after the real </pre> the ${} is minified', '<pre><b title="x">k</b></pre>${html`A   B`}', '<pre><b title="x">k</b></pre>${html`A B`}');
    tpl('control: a quoted </textarea> does end a <textarea>, whose text is raw', '<textarea><b title="</textarea>">${html`A   B`}', '<textarea><b title="</textarea>">${html`A B`}');
    tpl('an escaped line break in a <pre> tag', '<pre\\n>${html`A   B`}</pre>');
    tpl('control: a <p> with an escape in its tag is minified as ever', '<p\\fclass=x>${html`A   B`}</p>', '<p\\fclass=x>${html`A B`}</p>');
    tpl('a template in a ${} outside one is minified as ever', '<p>${html`<b>x    y</b>`}</p>  <pre></pre>${html`a   b`}', '<p>${html`<b>x y</b>`}</p> <pre></pre>${html`a b`}');
    tpl('a <style> cut by ${} (F14)', '<style>[title="A  B"]{color:${c}}  </style>  x', '<style>[title="A  B"]{color:${c}}  </style> x');
    tpl('whitespace next to a ${} stays, as one, and at the two ends', '\n  ${a}  ${b}  <b>  ${c}</b>  ', '\n${a} ${b} <b> ${c}</b> ');
    tpl('the three escapes that are no markup', 'a  \\`  \\${  \\\\  b', 'a \\` \\${ \\\\ b');
    tpl('an escape is no whitespace, and is read as the tag is handed it (F55, a line continuation)', '<p>long\\\ntext  x \\n \\u23F3  y</p>', '<p>long\\\ntext x \\n \\u23F3 y</p>');
    tpl('an escape that spells markup', '\\x3cpre>  a\\x3c/pre>');
    // Rests on the `</textarea junk>` edge (BACKLOG, parser edges): the parser keeps `A  B` in the
    // textarea where HTML closes it. Once that is fixed this is read as it looks; find another misread.
    tpl('what the framework reads otherwise than it looks: as written (Astra 1)', '<textarea>t</textarea junk>A  B<!--gone--></p>');
    tpl('a template the framework refuses', '<p  ?x="${a}">  </p>');
    tpl('a / before a space and > in an unquoted value: dropping the space would self-close it', '<a href=x/ >t</a>  <b>u</b>');
    tpl('a comment whose going would change what is read stays, the rest is done', '<p>a  <b  c=<!--x--></b></p>', minify('x=html`<p>a  <b  c=<!--x--></b></p>`').slice(7, -1));
    tpl('a tag that only ends in html is another function (F7)', '<!--note-->A  B', '<!--note-->A  B', 'myhtml');
    tpl('a method named html is another function', '<!--note-->A  B', '<!--note-->A  B', 'o.html');
    for (const [what, unit] of [['${} and comments', '${a}  <!-- c -->  <b  a="x  y"> t </b>'], ['a comment in a ${}', '${/*x*/a}' + 'a'.repeat(400)]]) {
        const time = (n) => { const s = 'html`' + unit.repeat(n) + '`'; let best = Infinity; for (let k = 0; k < 3; k++) { const t = performance.now(); minify(s); best = Math.min(best, performance.now() - t); } return best; };
        time(500);
        const ratio = time(16000) / time(4000);
        row(`linear: ${what}, 4x of it well under 16x the time`, ratio < 9, ratio.toFixed(1));
    }
}
// Where the map of a template points: every line has a mark, the text after a ${} has one, a comment taken out none
{
    const marked = (s) => { let out = ''; const m = []; minify(s, { emit: (p) => { out += p; }, mark: (o) => m.push([out.length, o]) }); return { out, at: (text) => { const g = out.indexOf(text), [a, o] = m.filter(x => x[0] <= g).pop(); return o + g - a; }, m }; };
    for (const s of ['html`a  b${x + y}MARK`', 'html`<p>\nMARK</p>`', 'html`<!--a-->MARK`', 'html`<!--a--><!--b--> MARK`', 'html`a${html`<b>  <i>\n\nMARK`}`', 'css`a\nMARK`']) {
        const r = marked(s), cols = r.m.map(x => x[0]);
        const line = r.out.lastIndexOf('\n', r.out.indexOf('MARK')) + 1;
        row(`map: ${JSON.stringify(s)}`, r.at('MARK') === s.indexOf('MARK') && new Set(cols).size === cols.length && (line === 0 || cols.includes(line)), JSON.stringify(r.m));
    }
    { const lines = []; let out = ''; minify('html`one\n${x}\n${y}`', { emit: (p) => { out += p; }, mark: () => lines.push(out.split('\n').length) });
      row('map: a line that holds only a ${} has a mark', [1, 2, 3].every(l => lines.includes(l)), lines.join()); }
}

// rewriteEmbedded(): only a real styles block is touched
{
    const re = (src) => rewriteEmbedded(src, { css: (s) => `[css:${s.trim()}]` });
    row('embedded: a styles block', re('const o = { styles: /*css*/`\n a { }\n` }') === 'const o = { styles: /*css*/`[css:a { }]` }', re('const o = { styles: /*css*/`\n a { }\n` }'));
    const notCss = "x = { styles: `a  ${'b  c'}` }; y = t ? styles : `a  b`; z = { lifestyles: `a  b` }; class K { static styles = `a  b` }; w = html`<p>  a  </p>`";
    row('embedded: a styles template with a ${}, a ternary arm, a key that only ends in "styles" and an html`` are left alone', re(notCss) === notCss, re(notCss));
    let err = null; try { re('html`${'); } catch (e) { err = e; }
    row('embedded refuses what the tokenizer refuses', err instanceof TokenizeError);
}

// What the build made of a template, read again from the output: tokenized anew, its texts cooked by JavaScript, and
// parsed by the framework. It must be what the source was, node for node, a whitespace run counted as one space.
// templateEdits() is not asked: this reads what was written, not what was meant to be.
{
    const OWN = /^(?:script|style|textarea|title|pre|code)$/;
    const node = (n, own) => n.type === 'text' && n.slot === undefined ? (own ? n.value : n.value.replace(/[ \t\r\n]+/g, ' '))
        : { ...n, children: (n.children || []).map(c => node(c, own || OWN.test(n.tag))) };
    const read = (src) => {
        const found = [], { warn } = console;
        const visit = (toks) => { for (const t of toks) if (t.t === 'tpl') { if (t.tag === 'html') found.push(t.quasis.map(q => src.slice(q.s, q.e))); for (const ex of t.exprs) visit(ex.tokens); } };
        visit(tokenize(src));
        console.warn = () => {};
        try { return found.map(raws => { const texts = cooked(raws); try { return texts ? JSON.stringify(node(htmlParse(texts), false)) : 'no template: ' + raws; } catch (e) { return 'refused: ' + raws; } }); }
        finally { console.warn = warn; }
    };
    const differs = (src, out) => { const a = read(src), b = read(out); return a.length !== b.length || a.some((x, k) => x !== b[k]); };
    // the reader itself, on outputs that are wrong
    for (const [what, src, out] of [['a ${} that was text', 'html`<p>$<!-- -->{price}</p>`', 'html`<p>${price}</p>`'], ['two texts made one', 'html`<x-c>a<!--n-->b</x-c>`', 'html`<x-c>ab</x-c>`'],
        ['a value squashed', 'html`<a title="a  b">`', 'html`<a title="a b">`'], ['a <pre> squashed', 'html`<pre>a  b</pre>`', 'html`<pre>a b</pre>`'], ['an escape made', 'html`<p>\\0<!--x-->1</p>`', 'html`<p>\\01</p>`']]) {
        row(`reading the output again finds ${what}`, differs(src, out) && !differs(src, src));
    }
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
    const files = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (e.name === 'node_modules' ? [] : files(path.join(dir, e.name))) : /\.js$/.test(e.name) ? [path.join(dir, e.name)] : []) : [];
    let templates = 0, changed = 0; const bad = [];
    const hard = ['html`<p>$<!-- -->{price}  x</p>`', 'html`<i>${html`<p>$<!-- -->{price}</p>`}  </i>`', 'html`<x-c>a<!--n-->b  </x-c>`', 'html`\\X3c!-- <input value=\\x22a  b\\x22> -->`', 'html`<p>\\0<!--x-->1  </p>`',
        'html`<x-c>\n  <!-- c -->\n  <b  a>x</b>\n</x-c>`', 'html`<pre  class="a  ${b}">  x  ${y}  </pre>  <textarea>  ${z}  <!-- t --></textarea>`', 'html`<a  href=${x}/q= title="><textarea>">A  B<!--gone--></textarea></a>`'];
    for (const [name, src] of [...hard.map((s, k) => ['hard ' + k, s]), ...['ui', 'site', 'examples'].flatMap(d => files(path.join(root, d))).map(f => [f, fs.readFileSync(f, 'utf8')])]) {
        let out; try { out = minify(src); } catch (e) { continue; }
        const n = read(src).length; templates += n; if (n && out !== src) changed++;
        if (differs(src, out)) bad.push(name);
    }
    row(`every html\`\` of ui, site and examples reads the same after the build (${templates} templates, ${changed} files changed)`, bad.length === 0 && templates > 500 && changed > 50, bad.slice(0, 5).join(', '));
}

console.log(`${fail ? '\u2717' : '\u2713'} js-tokens: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
