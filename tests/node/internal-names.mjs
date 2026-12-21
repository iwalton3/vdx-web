// INTERNAL_NAMES (tools/internal-names.js, read by the build's lint) must name every `_` property the
// framework keeps on a component element, or a prop/field of that name clobbers framework state
// with no warning.
// The set is hand-written - a grep is not the set - and this check keeps it matched to the code:
// every `this|el|component|host._name` on a non-comment line of lib/core, plus every `_name()`
// method of the element class, is either in INTERNAL_NAMES or in NOT_ON_ELEMENT below with its
// reason; and every name in either list is still found.
//
//   node tests/node/internal-names.mjs [lib/core dir]   (the dir: run it red on a scratch copy)

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CORE = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'lib', 'core'));
const { INTERNAL_NAMES } = await import(pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'tools', 'internal-names.js')).href);

// Caught by the pattern, but on an object that is not a component element
const STORE = 'a class store (store.js), not an element';
const X_AWAIT = "x-await-then's own members, on that one component only - in the set the lint would warn on its own class";
const NOT_ON_ELEMENT = new Map([
    ['_checkFieldShadow', STORE], ['_computeds', STORE], ['_disposed', STORE],
    ['_getterDescriptors', STORE], ['_getterNames', STORE], ['_methodNames', STORE], ['_state', STORE],
    ['_getContent', X_AWAIT], ['_trackPromise', X_AWAIT], ['_trackedPromise', X_AWAIT],
    ['_sub', X_AWAIT], ['_release', X_AWAIT], ['_letGo', X_AWAIT],
    ['_pendingXModel', 'a parser node (html-parser.js), not a DOM element'],
]);

const found = new Map(); // name -> first file:line
const add = (name, where) => { if (!found.has(name)) found.set(name, where); };
const isComment = (line) => /^\s*(\/\/|\/\*|\*)/.test(line);
const files = readdirSync(CORE).filter(f => f.endsWith('.js'));
if (files.length === 0) { console.error(`internal-names: no .js files in ${CORE}`); process.exit(1); }

for (const file of files) {
    readFileSync(join(CORE, file), 'utf8').split('\n').forEach((line, i) => {
        if (isComment(line)) return;
        for (const m of line.matchAll(/\b(?:this|el|component|host)\.(__?[a-zA-Z]+)\b/g)) add(m[1], `${file}:${i + 1}`);
        // Element-class methods, found by definition: one never called as this._x is still a name
        const def = file === 'component.js' && line.match(/^\s+(__?[a-zA-Z]+)\s*\([^)]*\)\s*\{/);
        if (def) add(def[1], `${file}:${i + 1}`);
    });
}

const problems = [];
for (const [name, where] of found) {
    if (INTERNAL_NAMES.has(name) && NOT_ON_ELEMENT.has(name)) problems.push(`${name} is in both lists`);
    else if (!INTERNAL_NAMES.has(name) && !NOT_ON_ELEMENT.has(name)) {
        problems.push(`${name} (${where}) is in neither INTERNAL_NAMES nor NOT_ON_ELEMENT - add it to one`);
    }
}
for (const name of [...INTERNAL_NAMES, ...NOT_ON_ELEMENT.keys()]) {
    if (!found.has(name)) problems.push(`${name} is listed but no longer found in lib/core - remove it`);
}

console.log(`internal-names: ${files.length} files, ${found.size} names, ${INTERNAL_NAMES.size} internal`);
if (problems.length) {
    for (const p of problems) console.error('  ' + p);
    process.exit(1);
}
