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

import { tokenize, allTokens } from '../../tools/js-tokens.js';

/** The code of `source` with strings, comments, regex literals and template text blanked, keeping
 *  ${...} expressions (nested templates included); and the regex literals. Throws on a source the
 *  tokenizer refuses. */
function codeOnly(source) {
    const out = source.split(''), regexes = [];
    const blank = (a, b) => { for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' '; };
    for (const t of allTokens(tokenize(source, { comments: true }))) {
        if (t.t === 'com' || t.t === 'str') blank(t.s, t.e);
        else if (t.t === 're') { regexes.push({ at: t.s, text: source.slice(t.s, t.e) }); blank(t.s, t.e); }
        else if (t.t === 'tpl') for (const q of t.quasis) blank(q.s, q.e);
    }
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
        let scanned;
        try { scanned = codeOnly(source); } catch (e) { found.push(`${relative(root, p)}: not tokenized (${e.message}) - the floor check could not read it`); continue; }
        const { code, regexes } = scanned;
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
