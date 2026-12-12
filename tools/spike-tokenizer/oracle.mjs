// Tokenizer spike: tools/js-tokens.js against TypeScript's parser. Dev-time only - TypeScript is
// loaded from another checkout and nothing in the repo may import it.
//   node tools/spike-tokenizer/oracle.mjs [--tokenizer <file>] [roots...]
// Default roots: lib ui tools tests examples site dist, and /working/mrepo-web/frontend without
// its vendored lib/ and componentlib/. The fixtures (tools/spike-tokenizer/fixtures) ride in
// under tools.
// Compared per file: every leaf token's span and kind, each template's span / quasi count / tag,
// and each token's nl flag against the text between TypeScript's consecutive tokens.
// A file TypeScript cannot parse proves nothing and is listed; under fixtures/tok it is a failure.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const args = process.argv.slice(2);
let tokPath = path.join(REPO, 'tools/js-tokens.js');
const roots = [];
for (let i = 0; i < args.length; i++) {
    if (args[i] === '--tokenizer') tokPath = path.resolve(args[++i]);
    else roots.push(path.resolve(args[i]));
}
const MREPO = '/working/mrepo-web/frontend';
if (roots.length === 0) {
    for (const r of ['lib', 'ui', 'tools', 'tests', 'examples', 'site', 'dist']) roots.push(path.join(REPO, r));
    if (fs.existsSync(MREPO)) roots.push(MREPO); else console.log(`(no ${MREPO} - skipped)`);
}
const SKIP = new Set([path.join(MREPO, 'lib'), path.join(MREPO, 'componentlib')]);

const { tokenize } = await import(pathToFileURL(tokPath).href);
const ts = createRequire('/home/izzie/Desktop/codemap/')('typescript');
const K = ts.SyntaxKind;

function walk(d, out = []) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        const p = path.join(d, e.name);
        if (SKIP.has(p)) continue;
        if (e.isDirectory()) walk(p, out);
        else if (/\.(js|mjs|cjs)$/.test(e.name)) out.push(p);
    }
    return out;
}

const TPL_PIECE = new Set([K.TemplateHead, K.TemplateMiddle, K.TemplateTail, K.NoSubstitutionTemplateLiteral]);
const kindOf = (k) => k === K.Identifier || k === K.PrivateIdentifier || (k >= K.FirstKeyword && k <= K.LastKeyword) ? 'id'
    : k === K.NumericLiteral || k === K.BigIntLiteral ? 'num'
    : k === K.StringLiteral ? 'str'
    : k === K.RegularExpressionLiteral ? 're' : 'p';
const HAS_NL = /[\n\r\u2028\u2029]/;

function oracle(sf, src) {
    const leaves = [];      // in document order, template pieces included (they bound the nl gaps)
    const tpls = new Map(); // "s:e" -> { quasis, tag }
    (function v(n) {
        if (n.kind >= K.FirstJSDocNode && n.kind <= K.LastJSDocNode) return;
        if (n.kind === K.TemplateExpression || n.kind === K.NoSubstitutionTemplateLiteral) {
            const par = n.parent;
            const tagged = par.kind === K.TaggedTemplateExpression && par.template === n;
            tpls.set(n.getStart(sf) + ':' + n.end, {
                quasis: n.kind === K.TemplateExpression ? n.templateSpans.length + 1 : 1,
                tag: !tagged ? null : par.tag.kind === K.Identifier ? par.tag.text : '',
            });
        }
        const kids = n.getChildren(sf);
        if (kids.length === 0) {
            if (n.kind === K.EndOfFileToken || n.kind === K.SyntaxList) return;
            if (n.end > n.getStart(sf)) leaves.push(n);
            return;
        }
        for (const k of kids) v(k);
    })(sf);
    const want = new Map(); // "s:e" -> "kind nl"
    let prevEnd = 0;
    for (const n of leaves) {
        const s = n.getStart(sf);
        if (!TPL_PIECE.has(n.kind)) want.set(s + ':' + n.end, kindOf(n.kind) + (HAS_NL.test(src.slice(prevEnd, s)) ? ' nl' : ''));
        else if (n.kind === K.TemplateHead || n.kind === K.NoSubstitutionTemplateLiteral) {
            // the tpl token itself: nl from the gap before its backtick
            const whole = n.kind === K.TemplateHead ? n.parent : n;
            want.set(s + ':' + whole.end, 'tpl' + (HAS_NL.test(src.slice(prevEnd, s)) ? ' nl' : ''));
        }
        prevEnd = n.end;
    }
    return { want, tpls };
}

function mine(src) {
    const got = new Map(), tpls = new Map();
    (function flat(toks) {
        for (const t of toks) {
            got.set(t.s + ':' + t.e, t.t + (t.nl ? ' nl' : ''));
            if (t.t === 'tpl') {
                tpls.set(t.s + ':' + t.e, { quasis: t.quasis.length, tag: t.tag });
                for (const ex of t.exprs) flat(ex.tokens);
            }
        }
    })(tokenize(src));
    return { got, tpls };
}

let files = 0, agree = 0, tokens = 0, mismatches = 0, ms = 0;
const counts = { id: 0, num: 0, str: 0, re: 0, tpl: 0, p: 0, tagged: 0, nl: 0 };
const bad = [], rejected = [];
for (const r of roots) for (const f of walk(r)) {
    const src = fs.readFileSync(f, 'utf8'); files++;
    const rel = path.relative(REPO, f);
    const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    if (sf.parseDiagnostics.length) {
        let verdict; try { tokenize(src); verdict = 'tokenizer accepts'; } catch (e) { verdict = 'tokenizer refuses: ' + e.message; }
        const d = sf.parseDiagnostics[0];
        const msg = `TypeScript rejects (${sf.parseDiagnostics.length}; first: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')} @${d.start}); ${verdict}`;
        if (rel.includes('fixtures/tok/')) { bad.push([rel, [msg]]); mismatches++; } else rejected.push([rel, msg]);
        continue;
    }
    const { want, tpls } = oracle(sf, src);
    let m; const t0 = performance.now();
    try { m = mine(src); } catch (e) { bad.push([rel, ['THROW ' + e.message]]); mismatches++; continue; }
    ms += performance.now() - t0;
    tokens += want.size;
    const d = [];
    const show = (key) => { const [s, e] = key.split(':').map(Number); return JSON.stringify(src.slice(s, Math.min(e, s + 30))) + '@' + key; };
    for (const [key, w] of want) {
        const k = w.split(' ')[0]; counts[k]++; if (w.endsWith(' nl')) counts.nl++;
        const g = m.got.get(key);
        if (g === undefined) d.push(`missing ${w} ${show(key)}`);
        else if (g !== w) d.push(`${show(key)}: want "${w}", got "${g}"`);
    }
    for (const [key, g] of m.got) if (!want.has(key)) d.push(`extra ${g} ${show(key)}`);
    for (const [key, w] of tpls) {
        if (w.tag !== null) counts.tagged++;
        const g = m.tpls.get(key);
        if (g && (g.quasis !== w.quasis || g.tag !== w.tag)) d.push(`template ${show(key)}: want ${JSON.stringify(w)}, got ${JSON.stringify(g)}`);
    }
    if (d.length) { bad.push([rel, d]); mismatches += d.length; } else agree++;
}
console.log(`tokenizer: ${path.relative(REPO, tokPath)}`);
console.log(`files ${files}: agree ${agree}, mismatching ${bad.length}, unparseable by TypeScript ${rejected.length}`);
console.log(`oracle tokens ${tokens} (id ${counts.id}, p ${counts.p}, str ${counts.str}, num ${counts.num}, tpl ${counts.tpl} of which tagged ${counts.tagged}, re ${counts.re}; nl-flagged ${counts.nl}); tokenizer time ${ms.toFixed(0)} ms`);
console.log(`mismatches ${mismatches}`);
for (const [f, d] of bad) { console.log(`  ${f}: ${d.length}`); for (const x of d.slice(0, 6)) console.log(`      ${x.slice(0, 220)}`); if (d.length > 6) console.log(`      ... ${d.length - 6} more`); }
for (const [f, msg] of rejected) console.log(`  not compared: ${f}: ${msg.slice(0, 200)}`);
process.exit(mismatches ? 1 : 0);
