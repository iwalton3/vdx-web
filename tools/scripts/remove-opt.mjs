#!/usr/bin/env node
/**
 * Codemod: takes the deprecated eval(opt()) off a template.
 *
 *   node tools/scripts/remove-opt.mjs [--dry-run] <files-or-directories...>
 *
 * It rewrites the documented form, a whole value after `=` or a key's `:` with the function in place:
 *   X.prototype.template = eval(opt(function() { ... }));   ->   X.prototype.template = function() { ... };
 *   { template: eval(opt(() => html`...`)) }                ->   { template: function() { return html`...`; } }
 * and lists every other use, unedited: another spelling, one inside another's function, one with a
 * comment in what would go. Exit code 1 while a use is left.
 *
 * The template is then an ordinary one: state re-runs all of it, and a name captured in its body updates.
 * Where that is too slow: docs/optimization.md. It reads .js and .mjs, not pages, takes any `opt` for
 * VDX's, and leaves the import of `opt`.
 */
import fs from 'fs';
import path from 'path';
import { tokenize, evalOptCalls, closing, isP, isId } from '../js-tokens.js';
import { parseError, notUtf8 } from '../parse-check.js';

/** What replaces the eval() call at toks[i], as [from, to, text], or null when it is not the documented form. */
function rewrite(source, toks, i) {
    const end = closing(toks, i + 1), optEnd = closing(toks, i + 3), next = toks[end + 1];
    const lastBefore = (k) => isP(toks[k - 1], ',') ? k - 2 : k - 1;
    const value = isP(toks[i - 1], '=') || (isP(toks[i - 1], ':') && isP(toks[i - 3], '{', ','));
    const ends = !next || isP(next, ',', ';', '}') || (next.nl && next.t === 'id' && !isId(next, 'in', 'instanceof'));
    if (!value || !ends || !isP(toks[i + 1], '(') || !isId(toks[i + 2], 'opt') || !isP(toks[i + 3], '(') || lastBefore(end) !== optEnd) return null;

    const first = i + 4, last = lastBefore(optEnd), arrow = isP(toks[first + 2], '=>');
    const open = isId(toks[first], 'function') ? first + 1 : first, body = open + (arrow ? 3 : 2);
    if (!isP(toks[open], '(') || !isP(toks[open + 1], ')')) return null;
    const block = toks[body].body && closing(toks, body) === last;
    if (!arrow && !block) return null;
    for (let k = body; !block && k <= last; k++) {
        if (isP(toks[k], ',')) return null;
        if (isP(toks[k], '(', '[', '{')) k = closing(toks, k);
    }
    const from = toks[arrow ? body : first].s, to = toks[last].e;
    if (/\/[/*]/.test(source.slice(toks[i].s, from) + source.slice(to, toks[end].e))) return null;
    const text = source.slice(from, to);
    return [toks[i].s, toks[end].e, !arrow ? text : block ? `function() ${text}` : `function() { return ${text}; }`];
}

const isSource = (name) => /\.m?js$/i.test(name);
// Not through a link: what it points at may be another project's
function* sourcesIn(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const at = path.join(dir, entry.name);
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        if (entry.isDirectory()) yield* sourcesIn(at);
        else if (entry.isFile() && isSource(entry.name)) yield at;
    }
}
function* collect(target) {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) console.log(`skipped   ${target}: a link`);
    else if (stat.isDirectory()) yield* sourcesIn(target);
    else if (isSource(target)) yield target;
    else console.log(`skipped   ${target}: not a .js or .mjs file`);
}

const args = process.argv.slice(2), dryRun = args.includes('--dry-run'), targets = args.filter(a => a !== '--dry-run');
if (!targets.length) { console.error('usage: node tools/scripts/remove-opt.mjs [--dry-run] <files-or-directories...>'); process.exit(1); }
let rewritten = 0, left = 0;
for (const file of targets.flatMap(t => [...collect(t)])) {
    const source = fs.readFileSync(file, 'utf8');
    const leave = (at, why) => { left++; console.log(`left      ${file}:${source.slice(0, at).split('\n').length}${why}`); };
    // before the words are looked for: UTF-16 holds neither, to this reader
    const notText = notUtf8(file);
    if (notText) { leave(0, `: ${notText}`); continue; }
    if (!/\beval\b/.test(source) || !/\bopt\b/.test(source)) continue;
    let calls, out = '', at = 0, until = 0, edits = 0;
    try { calls = [...evalOptCalls(tokenize(source))]; } catch (e) { leave(e.pos ?? 0, `: ${e.message}`); continue; }
    for (const { toks, i } of calls) {
        const start = toks[i].s, nested = start < until, edit = nested ? null : rewrite(source, toks, i);
        if (!nested) until = toks[closing(toks, i + 1)].e;
        if (!edit) { leave(start, nested ? ': inside another' : ''); continue; }
        out += source.slice(at, edit[0]) + edit[2];
        at = edit[1];
        edits++;
    }
    if (!edits) continue;
    out += source.slice(at);
    const why = parseError(out, file);
    if (why) { leave(0, `: not written, the result does not parse: ${why}`); continue; }
    if (!dryRun) fs.writeFileSync(file, out);
    rewritten += edits;
    console.log(`rewritten ${file}: ${edits}`);
}
console.log(`${rewritten} rewritten${dryRun ? ' (dry run, nothing written)' : ''}, ${left} left`);
process.exit(left ? 1 : 0);
