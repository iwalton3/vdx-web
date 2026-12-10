// node tests/node/no-round-citations.mjs [dir...]
// Comments in lib/ and ui/ give the reason, not the review round, ruling id or date it came from:
// those live in commit messages and the triage records. Reads comments only (never code or
// strings) and exits 1 with file:line for each citation, or when it checked no files.
// --self-test proves it catches one in a comment and skips the same text in a string.
import fs from 'node:fs';
import path from 'node:path';
import { maskStringsAndComments } from '../../tools/template-lint.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const PATTERN = /owner ruling|owner,? 20[0-9]{2}|review (r[0-9]+|20[0-9]{2})|\br[0-9]+ [A-Z][0-9]+|\bQ-A[0-9]*\b|\bD-[A-Z]{3,}|\bL-MODE\b|\b(Astra|Fable|Sol)\b|RESIDUALS|\(owner\b/g;

/** Each comment's text and its offset. keepStringContents blanks comments and regex bodies only,
 *  so a `//` or `/*` the mask blanked starts a comment; it is read from the source to its end. */
export function comments(source) {
    const kept = maskStringsAndComments(source, { keepStringContents: true });
    const out = [];
    for (let i = 0; i < source.length - 1; i++) {
        if (source[i] !== '/' || kept[i] !== ' ') continue;
        const next = source[i + 1];
        if (next !== '/' && next !== '*') continue;
        let end = next === '/' ? source.indexOf('\n', i) : source.indexOf('*/', i + 2) + 2;
        if (end <= 1 || end === -1) end = source.length;
        out.push({ at: i, text: source.slice(i, end) });
        i = end - 1;
    }
    return out;
}

export function citations(source) {
    const hits = [];
    for (const c of comments(source)) {
        for (const m of c.text.matchAll(PATTERN)) {
            const at = c.at + m.index;
            hits.push({ line: source.slice(0, at).split('\n').length, match: m[0] });
        }
    }
    return hits;
}

function walk(dir, files = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(p, files);
        else if (entry.name.endsWith('.js')) files.push(p);
    }
    return files;
}

if (process.argv.includes('--self-test')) {
    const caught = citations('const a = 1;\n// review r9 F1: the reason\n').length;
    const inString = citations("const a = 'review r9 F1';\nconst b = `owner ruling ${a}`;\n").length;
    const inCode = citations('if (owner && owner.children) f(owner);\n').length;
    const ok = caught === 1 && inString === 0 && inCode === 0;
    console.log(`${ok ? 'ok  ' : 'FAIL'} self-test: comment ${caught} (want 1), string ${inString} (want 0), code ${inCode} (want 0)`);
    process.exit(ok ? 0 : 1);
}

const dirs = process.argv.slice(2).filter(a => !a.startsWith('--'));
const files = (dirs.length ? dirs : ['lib', 'ui']).flatMap(d => walk(path.resolve(ROOT, d)));
let count = 0;
for (const file of files) {
    for (const hit of citations(fs.readFileSync(file, 'utf8'))) {
        count++;
        console.log(`${path.relative(ROOT, file)}:${hit.line}: ${hit.match}`);
    }
}
if (files.length === 0) { console.log('no-round-citations: checked 0 files'); process.exit(1); }
console.log(`no-round-citations: ${count} citation(s) in comments, ${files.length} files checked`);
process.exit(count ? 1 : 0);
