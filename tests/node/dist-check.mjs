/**
 * dist/ is a build artifact of lib/, and every suite in this repo runs lib/.
 * So dist/ can be stale, or fail to parse, while everything is green - and
 * the first thing to notice is a downstream app that no longer boots. This
 * runs in node, needs no server, and fails on either.
 *
 *   node tests/node/dist-check.mjs
 *
 * Fresh: rebuilding with the bundler (no-arg mode) reproduces dist/ byte for
 * byte. If it does not, the rebuilt files are left in place - they are the
 * correct ones - and the run fails so they get committed.
 */
import { readFileSync, readdirSync, copyFileSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist');
const files = () => readdirSync(dist).filter(f => f.endsWith('.js')).sort();
const digest = f => createHash('md5').update(readFileSync(join(dist, f))).digest('hex');

let failed = 0;
const fail = msg => { failed++; console.error('✗ ' + msg); };

// --pin <file...>: only the floor check, on those files (to prove it catches a defect)
const pinAt = process.argv.indexOf('--pin');
const pinOnly = pinAt === -1 ? null : process.argv.slice(pinAt + 1);

// Above the floor (MDN browser-compat-data, first versions: Chrome / Firefox / Safari). Matched
// against code only: strings, comments and template text are blanked, ${...} expressions kept.
const FLOOR_SYNTAX = [
    [/\?\?=|\|\|=|&&=/, 'logical assignment (85 / 79 / 14)'],
    [/\bstatic\s*\{/, 'a static initialization block (94 / 93 / 16.4)'],
    [/#[A-Za-z_$]/, 'a private field or method, or #x in (74-91 / 90 / 14.1-15)'],
];
const FLOOR_API = [
    [/\.replaceChildren\s*\(/, 'Element.replaceChildren (86 / 78 / 14)'],
    [/\.at\s*\(/, 'Array/String .at() (92 / 90 / 15.4)'],
    [/\.replaceAll\s*\(/, 'String.replaceAll (85 / 77 / 13.1)'],
    [/\bObject\.hasOwn\s*\(/, 'Object.hasOwn (93 / 92 / 15.4)'],
    [/\bstructuredClone\s*\(/, 'structuredClone (98 / 94 / 15.4)'],
    [/\bWeakRef\b/, 'WeakRef (84 / 79 / 14.1)'],
    [/\.findLast(Index)?\s*\(/, 'Array.findLast (97 / 104 / 15.4)'],
];
const FLOOR_REGEX = [
    [/\(\?<[=!]/, 'regex lookbehind (62 / 78 / 16.4)'],
    [/\(\?<[A-Za-z_$]/, 'regex named groups (64 / 78 / 11.1)'],
];
// file:line of a deliberate match (a user's own variable named like an API), relative to the repo
const FLOOR_ALLOW = new Set([]);

import { startsRegexLiteral, skipRegex } from '../../tools/js-scan.js';

/** The code of `source` with strings, comments, regex bodies and template text blanked, keeping
 *  ${...} expressions (walked as code, nested templates included); and the regex literals. */
function codeOnly(source) {
    const out = source.split(''), regexes = [];
    const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
    // walk code from i until an unmatched '}' at depth 0 (inside ${...}) or the end; returns that index
    const walk = (i, inExpr) => {
        let depth = 0, lastSig = '(', lastWord = '';
        while (i < source.length) {
            const c = source[i];
            if (c === '/' && source[i + 1] === '/') { const e = source.indexOf('\n', i); const end = e === -1 ? source.length : e; blank(i, end); i = end; continue; }
            if (c === '/' && source[i + 1] === '*') { const e = source.indexOf('*/', i + 2); const end = e === -1 ? source.length : e + 2; blank(i, end); i = end; continue; }
            if (c === '"' || c === "'") {
                let j = i + 1;
                while (j < source.length && source[j] !== c && source[j] !== '\n') j += source[j] === '\\' ? 2 : 1;
                blank(i, j + 1); i = j + 1; lastSig = c; lastWord = ''; continue;
            }
            if (c === '`') {
                let j = i + 1, textStart = j;
                while (j < source.length && source[j] !== '`') {
                    if (source[j] === '\\') { j += 2; continue; }
                    if (source[j] === '$' && source[j + 1] === '{') { blank(textStart, j); j = walk(j + 2, true) + 1; textStart = j; continue; }
                    j++;
                }
                blank(textStart, j); i = j + 1; lastSig = '`'; lastWord = ''; continue;
            }
            if (c === '/' && startsRegexLiteral(source, i, lastSig, lastWord)) {
                const end = skipRegex(source, i); regexes.push({ at: i, text: source.slice(i, end) }); blank(i, end);
                i = end; lastSig = '/'; lastWord = ''; continue;
            }
            if (c === '{' || c === '(' || c === '[') depth++;
            if (c === '}' || c === ')' || c === ']') { if (depth === 0 && inExpr && c === '}') return i; depth--; }
            if (/[A-Za-z_$]/.test(c)) {
                let j = i; while (j < source.length && /[\w$]/.test(source[j])) j++;
                lastWord = source.slice(i, j); lastSig = source[j - 1]; i = j; continue;
            }
            if (!/\s/.test(c)) { lastSig = c; lastWord = ''; }
            i++;
        }
        return i;
    };
    walk(0, false);
    return { code: out.join(''), regexes };
}

function walkJs(dir, acc = []) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walkJs(p, acc); else if (e.name.endsWith('.js')) acc.push(p);
    }
    return acc;
}

function floorPin(paths) {
    if (paths.length === 0) return ['the floor check read no files'];
    const found = [];
    for (const p of paths) {
        const source = readFileSync(p, 'utf8');
        const { code, regexes } = codeOnly(source);
        const lineAt = (i) => source.slice(0, i).split('\n').length;
        const where = (i) => `${relative(root, p)}:${lineAt(i)}`;
        for (const [re, what] of [...FLOOR_SYNTAX, ...FLOOR_API]) {
            const g = new RegExp(re.source, 'g');
            for (const m of code.matchAll(g)) if (!FLOOR_ALLOW.has(where(m.index))) found.push(`${where(m.index)}: ${what} is above the browser floor`);
        }
        for (const r of regexes) for (const [re, what] of FLOOR_REGEX) {
            if (re.test(r.text) && !FLOOR_ALLOW.has(where(r.at))) found.push(`${where(r.at)}: ${what} is above the browser floor`);
        }
    }
    console.log(`  floor check: ${paths.length} files read`);
    return found;
}

if (pinOnly) {
    const found = floorPin(pinOnly);
    for (const p of found) fail(p);
    process.exit(found.length ? 1 : 0);
}

// 1. every bundle parses, read as the module it is (an .mjs probe path)
for (const f of files()) {
    const probe = join(dist, f + '.check.mjs');
    copyFileSync(join(dist, f), probe);
    try {
        execFileSync(process.execPath, ['--check', probe], { stdio: 'pipe' });
    } catch (e) {
        const why = String(e.stderr || e.message).trim().split('\n').filter(l => /Error/.test(l)).join(' ');
        fail(`dist/${f} does not parse: ${why}`);
    } finally {
        unlinkSync(probe);
    }
}

// 2. every bundle is what lib/ bundles to today
const before = Object.fromEntries(files().map(f => [f, digest(f)]));
try {
    execFileSync(process.execPath, [join(root, 'tools', 'bundler-esm.js')], { cwd: root, stdio: 'pipe' });
} catch (e) {
    fail(`the bundler failed: ${String(e.stderr || e.message).trim().split('\n').slice(-3).join(' ')}`);
}
const after = Object.fromEntries(files().map(f => [f, digest(f)]));
for (const f of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (before[f] !== after[f]) {
        fail(`dist/${f} was stale - regenerated now; commit it`);
    }
}

// 3. the browser floor (README: Chrome/Edge 80, Firefox 75, Safari 16): no newer syntax or API in
// what the zips ship - dist/, and lib/ and ui/ unbundled
const pinFails = floorPin([
    ...files().map(f => join(dist, f)),
    ...walkJs(join(root, 'lib')), ...walkJs(join(root, 'ui')),
]);
for (const p of pinFails) fail(p);

if (failed) {
    console.error(`\n${failed} dist problem(s)`);
    process.exit(1);
}
console.log(`✓ dist/ parses and is fresh (${files().length} bundles); nothing above the browser floor`);
