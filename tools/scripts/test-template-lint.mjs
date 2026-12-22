#!/usr/bin/env node
/**
 * Template-lint fixture verification.
 *
 * Each fixture file in scripts/template-lint-fixtures/ annotates lines that
 * MUST produce a finding with a trailing marker naming the check id:
 *
 *     <button on-click="typo">x</button> <!-- LINT-EXPECT: t1-handler -->
 *
 * Every annotated line must be reported with that check id, at the severity SEVERITY
 * gives it (a check with two names one in the marker: `t8-list-control error`), EXACTLY ONCE, and
 * no unannotated line may be reported at all (near-miss negatives are the
 * point of the suite). The once-only part matters: findTemplates yields nested
 * html`` literals as templates of their own, so a rule that scans a template's
 * whole source range sees an inner call once per enclosing template.
 * Exit 0 = all fixtures pass.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildRegistry, lintTemplates, CHECK_IDS } from '../template-lint.js';

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'template-lint-fixtures');
const files = fs.readdirSync(fixtureDir).filter(f => f.endsWith('.js')).sort();

const entries = files.map(f => ({
    path: path.join(fixtureDir, f),
    content: fs.readFileSync(path.join(fixtureDir, f), 'utf-8'),
}));

const registry = buildRegistry(entries);

// As docs/optimization.md lists them: an error fails CI, a warning does not
const SEVERITY = { 't0-scan': 'error', 't1-handler': 'error', 't2-xmodel': 'error', 't3-refs': 'warn', 't4-modifiers': 'error',
    't5-props': 'warn', 't6-events': 'info', 't6-prop-docs': 'warn', 't7-binding': 'error', 't8-list-control': 'warn',
    't9-list-item': 'error', 't10-inline-events': 'error', 't11-attr-stringify': 'warn', 't12-manual-bind': 'warn',
    't13-bool-false': 'error', 't14-bool-string': 'warn', 't15-attr-slot': 'error', 't16-native-case': 'error' };

let failures = 0;
let checked = 1;
// What --fail-on takes: each check the lint's source names, and no other
const source = fs.readFileSync(path.join(fixtureDir, '../../template-lint.js'), 'utf-8'), used = new Set([...source.matchAll(/\bon\('(t\d+-[a-z-]+)'\)/g)].map(m => m[1]));
if (CHECK_IDS.join() !== Object.keys(SEVERITY).join() || [...used].sort().join() !== [...CHECK_IDS].sort().join()) {
    console.log(`\x1b[31m✗ CHECK_IDS is not the list of checks a switch turns off: ${CHECK_IDS.join(', ')} / ${[...used].join(', ')}\x1b[0m`);
    failures++;
}

for (const entry of entries) {
    const rel = path.basename(entry.path);
    const expected = new Map(); // "line" -> checkId
    const severity = new Map(); // "line" -> severity
    const wording = new Map();  // "line" -> what the message must say, when the marker ends in /regex/
    entry.content.split('\n').forEach((text, i) => {
        const m = /LINT-EXPECT:\s*([\w-]+)(?:\s+(error|warn|info)\b)?(?:\s+\/(.+)\/)?/.exec(text);
        if (m) { expected.set(i + 1, m[1]); severity.set(i + 1, m[2] || SEVERITY[m[1]]); if (m[3]) wording.set(i + 1, new RegExp(m[3])); }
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
        } else if (hit.severity !== severity.get(line)) {
            console.log(`\x1b[31m✗ ${rel}:${line} ${checkId} is ${hit.severity}, expected ${severity.get(line)}\x1b[0m`);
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
    // ...and changed text is scanned again, not answered from the registry's scan
    checked++;
    const again = lintTemplates(bad.content.replace('${a`', '${a}`'), bad.path, reg);
    if (!(again.length === 1 && again[0].checkId === 't10-inline-events')) {
        console.log(`\x1b[31m✗ a refused file, repaired and linted again: expected one t10-inline-events, got ${JSON.stringify(again)}\x1b[0m`);
        failures++;
    }
    checked++;
    if (lintTemplates(bad.content, bad.path, reg, { disable: new Set(['t0-scan']) }).length !== 0) {
        console.log('\x1b[31m✗ --disable t0-scan still reported\x1b[0m');
        failures++;
    }
}

// The parser's advice on a template is printed once: the t15 strict re-parse is silent (B6)
{
    const p = path.join(fixtureDir, 'warn.js'), content = 'const t = html`<script>${x}</script>`;';
    const reg = buildRegistry([{ path: p, content }]);
    const { warn } = console; let n = 0;
    console.warn = () => { n++; };
    try { lintTemplates(content, p, reg); } finally { console.warn = warn; }
    checked++;
    if (n !== 1) { console.log(`\x1b[31m✗ a template with one parser warning: printed ${n} times, expected once\x1b[0m`); failures++; }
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
    // t8 reads the slot's own tokens: this `yield` takes a regex only because it is in a generator
    got = ids(lintOne('function* view() { return html`${(yield /[}]/) ? html`a` : null}`; }'));
    checked++;
    if (got !== '1:t8-list-control') { console.log(`\x1b[31m✗ a ternary after yield /regex/: expected 1:t8-list-control, got ${got || 'nothing'}\x1b[0m`); failures++; }
    for (const [what, src, want, opts, severity] of [
        ['a quote escaped in the template closes nothing (F27)', 'html`<input title=\\"hello > ${items.map(i=>html`<i/>`)}\\">`', ''],
        ['... and one that is there does', 'html`<input title=\\"hello\\">${items.map(i=>html`<i/>`)}`', '1:t8-list-control'],
        ['an escape is read as JavaScript reads it: \\X3c is X3c, text', 'html`\\X3c!-- <button @click="x"> -->`', '1:t7-binding'],
        ['... and so opens no tag', 'html`\\X3cbutton @click="x">`', ''],
        ['an escape JavaScript refuses does not hide the template from the checks', 'html`<p @click="x">\\01</p>`', '1:t7-binding'],
        ['t8: a list of templates tagged as a member', 'html`<ul>${items.map(i => vdx.html`<li>${i}</li>`)}</ul>`', '1:t8-list-control', null, 'error'],
        ['t8: a joined list of strings beside a template is no list of templates', 'html`<div>${names.map(String).join(", ") || html `<i>empty</i>`}</div>`', '1:t8-list-control', null, 'warn'],
        ['... nor without the space', 'html`<div>${names.map(String).join(", ") || html`<i>empty</i>`}</div>`', '1:t8-list-control', null, 'warn'],
        ['t8: a list of templates that goes on is not seen to reach the slot', 'html`<div>${items.map(i => html`<i/>`).filter(Boolean)}</div>`', '1:t8-list-control', null, 'warn'],
        ['t8: a list of templates that is a branch of a ternary reaches the slot', 'html`<div>${on ? items.map(i => html`<i/>`) : ""}</div>`', '1:t8-list-control', null, 'error'],
        ['... the other branch, and the left of a ||', 'html`<div>${on ? "" : items.map(i => html`<i/>`)}${items.map(i => html`<i/>`) || "none"}</div>`', '1:t8-list-control,1:t8-list-control', null, 'error'],
        ['... but not one a call takes in', 'html`<div>${pick(on ? items.map(i => html`<i/>`) : [])}</div>`', '1:t8-list-control', null, 'warn'],
        ['the documented suppression above the template', 'class X extends Component {\n template() {\n  // vdx-lint-disable-next-line t7-binding\n  return html`<button @click="x">OK</button>`;\n }\n}', ''],
        ['... which reaches only the line below it', 'class X extends Component {\n template() {\n  // vdx-lint-disable-next-line t7-binding\n  return html`<div>\n<button @click="x">OK</button></div>`;\n }\n}', '5:t7-binding'],
        ['t13 off, t14 on: no t13 (F38)', 'html`<button disabled="false">x</button>`', '', { disable: new Set(['t13-bool-false']) }],
        ['t13 sees a flag in its lowercase form too: it binds as the text "false"', 'class A extends Component { static props = { showIcon: false }; template() { return html`<x-a showicon="false"></x-a>`; } }\ndefineComponent("x-a", A);', '1:t13-bool-false', { disable: new Set(['t5-props']) }],
        ['x-model on a table: its change is the selection', 'html`<cl-datatable x-model="rows"></cl-datatable>`', '1:t2-xmodel', null, 'warn'],
        ['x-model on a dialog, an event handler beside it', 'html`<div>\n<cl-dialog on-change="${f}" x-model="open"></cl-dialog></div>`', '2:t2-xmodel', null, 'warn'],
        ['... not the prop with on-change', 'html`<cl-datatable value="${r}" selection="${s}" on-change="${f}"></cl-datatable><cl-dialog visible="${o}" on-change="${f}"></cl-dialog>`', ''],
        ['... nor a component whose change is its value', 'html`<cl-calendar x-model="d"></cl-calendar><cl-orderable-list x-model="l"></cl-orderable-list>`', ''],
        ['... nor an own component of that name without the prop', 'class D extends Component { static props = { value: "" }; }\ndefineComponent("cl-dialog", D);\nhtml`<cl-dialog x-model="v"></cl-dialog>`', ''],
        ['t14 off, t13 on', 'html`<button disabled="false" hidden="true">x</button>`', '1:t13-bool-false', { disable: new Set(['t14-bool-string']) }],
    ]) {
        const p = path.join(fixtureDir, 'inline.js'), found = lintTemplates(src, p, buildRegistry([{ path: p, content: src }]), opts || undefined); got = ids(found);
        checked++;
        if (severity && found.some(i => i.severity !== severity)) got += ' as ' + found.map(i => i.severity);
        if (got !== want) { console.log(`\x1b[31m✗ ${what}: expected ${want || 'nothing'}, got ${got || 'nothing'}\x1b[0m`); failures++; }
    }
    for (const [src, and] of [['html`${n && ({[key]: html`abc`})[key]}`', true], ['html`${n && ({ a: 1, [f(x)]: html`abc`})[key]}`', true], ['html`${n && (a ? b[0] : html`abc`)}`', false], ['html`${a ? b[0] : html`abc`}`', false]]) {
        checked++;
        const said = lintOne(src)[0]?.message;
        if (!said || said.startsWith('&&') !== and) { console.log(`\x1b[31m✗ the operator that picks the template (F28), ${src}: ${said}\x1b[0m`); failures++; }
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
