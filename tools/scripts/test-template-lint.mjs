#!/usr/bin/env node
/**
 * Template-lint fixture verification.
 *
 * Each fixture file in scripts/template-lint-fixtures/ annotates lines that
 * MUST produce a finding with a trailing marker naming the check id:
 *
 *     <button on-click="typo">x</button> <!-- LINT-EXPECT: t1-handler -->
 *
 * Every annotated line must be reported with that check id, EXACTLY ONCE, and
 * no unannotated line may be reported at all (near-miss negatives are the
 * point of the suite). The once-only part matters: findTemplates yields nested
 * html`` literals as templates of their own, so a rule that scans a template's
 * whole source range sees an inner call once per enclosing template.
 * Exit 0 = all fixtures pass.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildRegistry, lintTemplates } from '../template-lint.js';

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'template-lint-fixtures');
const files = fs.readdirSync(fixtureDir).filter(f => f.endsWith('.js')).sort();

const entries = files.map(f => ({
    path: path.join(fixtureDir, f),
    content: fs.readFileSync(path.join(fixtureDir, f), 'utf-8'),
}));

const registry = buildRegistry(entries);

let failures = 0;
let checked = 0;

for (const entry of entries) {
    const rel = path.basename(entry.path);
    const expected = new Map(); // "line" -> checkId
    const wording = new Map();  // "line" -> what the message must say, when the marker ends in /regex/
    entry.content.split('\n').forEach((text, i) => {
        const m = /LINT-EXPECT:\s*([\w-]+)(?:\s+\/(.+)\/)?/.exec(text);
        if (m) { expected.set(i + 1, m[1]); if (m[2]) wording.set(i + 1, new RegExp(m[2])); }
    });

    const actual = lintTemplates(entry.content, entry.path, registry);
    const actualByLine = new Map(actual.map(i => [i.line, i]));

    const countByLine = new Map();
    for (const issue of actual) countByLine.set(issue.line, (countByLine.get(issue.line) || 0) + 1);

    for (const [line, checkId] of expected) {
        checked++;
        const hit = actualByLine.get(line);
        if (!hit) {
            console.log(`\x1b[31m✗ ${rel}:${line} expected ${checkId}, got nothing\x1b[0m`);
            failures++;
        } else if (hit.checkId !== checkId) {
            console.log(`\x1b[31m✗ ${rel}:${line} expected ${checkId}, got ${hit.checkId}\x1b[0m`);
            failures++;
        } else if (wording.has(line) && !wording.get(line).test(hit.message)) {
            console.log(`\x1b[31m✗ ${rel}:${line} ${checkId} says "${hit.message}", expected ${wording.get(line)}\x1b[0m`);
            failures++;
        } else if (countByLine.get(line) > 1) {
            console.log(`\x1b[31m✗ ${rel}:${line} ${checkId} reported ${countByLine.get(line)} times (duplicate)\x1b[0m`);
            failures++;
        }
    }
    for (const issue of actual) {
        checked++;
        if (!expected.has(issue.line)) {
            console.log(`\x1b[31m✗ ${rel}:${issue.line} unexpected ${issue.checkId}: ${issue.message}\x1b[0m`);
            failures++;
        }
    }
}

// A file the tokenizer refuses is reported, never skipped or guessed at. In memory: a fixture
// file that does not parse would trip every other tool that walks tools/.
{
    const bad = { path: path.join(fixtureDir, 'refused.js'), content: "import { html } from './x.js';\nconst a = 1;\nconst t = html`<button onclick=\"f()\">${a`;\n" };
    const reg = buildRegistry([...entries, bad]);
    const issues = lintTemplates(bad.content, bad.path, reg);
    checked++;
    if (!(issues.length === 1 && issues[0].checkId === 't0-scan' && issues[0].severity === 'error' && issues[0].line === 3)) {
        console.log(`\x1b[31m✗ a refused file: expected one t0-scan error on line 3, got ${JSON.stringify(issues)}\x1b[0m`);
        failures++;
    }
    // ...and without the registry's scan (the optimizer re-lints changed text)
    checked++;
    const again = lintTemplates(bad.content + '\n', bad.path, reg);
    if (!(again.length === 1 && again[0].checkId === 't0-scan')) {
        console.log(`\x1b[31m✗ a refused file, re-scanned: expected one t0-scan, got ${JSON.stringify(again)}\x1b[0m`);
        failures++;
    }
    checked++;
    if (lintTemplates(bad.content, bad.path, reg, { disable: new Set(['t0-scan']) }).length !== 0) {
        console.log('\x1b[31m✗ --disable t0-scan still reported\x1b[0m');
        failures++;
    }
}

// Astra round 1: both returned [] where the hand scanner reported t10.
{
    const lintOne = (content) => { const p = path.join(fixtureDir, 'inline.js'); return lintTemplates(content, p, buildRegistry([{ path: p, content }])); };
    const ids = (issues) => issues.map(i => `${i.line}:${i.checkId}`).join(',');
    // an object at the start of a ${} is not a block, so `{} / html`..` / 2` is two divisions, not a regex
    let got = ids(lintOne('const a=`${{} / html`<input onclick="f()">` / 2}`'));
    checked++;
    if (got !== '1:t10-inline-events') { console.log(`\x1b[31m✗ a template between two divisions inside \${}: expected 1:t10-inline-events, got ${got || 'nothing'}\x1b[0m`); failures++; }
    // ...nor is a function or class at the start of a ${} a declaration (Astra round 2)
    for (const head of ['function(){}', 'class{}']) {
        got = ids(lintOne('const x=`${' + head + ' / html`<input onclick="f()">` / 2}`'));
        checked++;
        if (got !== '1:t10-inline-events') { console.log(`\x1b[31m✗ a template after ${head} at the start of \${}: expected 1:t10-inline-events, got ${got || 'nothing'}\x1b[0m`); failures++; }
    }
    // a refusal is about the whole file: a disable comment above the offending line does not hide it
    got = ids(lintOne('html`<input onclick="f()">`;\n// vdx-lint-disable-next-line\n('));
    checked++;
    if (got !== '3:t0-scan') { console.log(`\x1b[31m✗ a refused file with a disable comment above the refusal: expected 3:t0-scan, got ${got || 'nothing'}\x1b[0m`); failures++; }
}

if (failures === 0) {
    console.log(`\x1b[32m✓ template-lint fixtures pass (${checked} assertions, ${files.length} files)\x1b[0m`);
    process.exit(0);
} else {
    console.log(`\x1b[31m✗ ${failures} fixture failure(s)\x1b[0m`);
    process.exit(1);
}
