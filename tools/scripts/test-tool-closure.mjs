// The files tools/optimize.js and tools/template-lint.js import (relative imports, followed) must all
// ship: in the vdx-tools zip (tools/make-release-zips.js) and in the mrepo vendoring
// (tools/scripts/vendor-downstream.sh). Both lists are written by hand; this compares them with the
// imports. node tools/scripts/test-tool-closure.mjs [tree]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'));

// Column-0 import/export statements only: a comment or a string quoting an import is not one
const IMPORT = /^(?:import|export)\b[^;]*?\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]|^import\s*['"](\.{1,2}\/[^'"]+)['"]/gm;
const need = new Set();
const walk = (rel) => {
    if (need.has(rel)) return;
    need.add(rel);
    const src = fs.readFileSync(path.join(root, rel), 'utf8');   // a missing file throws: the closure is wrong
    for (const m of src.matchAll(IMPORT)) walk(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1] || m[2])));
};
walk('tools/optimize.js');
// optimize.js imports template-lint.js: if the walk did not see that, the pattern no longer
// matches the imports and every list would pass
if (!need.has('tools/template-lint.js')) {
    console.log('FAIL the import walk found no template-lint.js under optimize.js: the IMPORT pattern is out of date');
    process.exit(1);
}
walk('tools/template-lint.js');

const zipSrc = fs.readFileSync(path.join(root, 'tools/make-release-zips.js'), 'utf8');
const zipBlock = zipSrc.slice(zipSrc.indexOf("'vdx-tools'"));
const zipList = zipBlock.slice(zipBlock.indexOf('contents:'), zipBlock.indexOf(']'));
const zip = new Set([...zipList.matchAll(/'([^']+)'/g)].map(m => m[1]));

const sh = fs.readFileSync(path.join(root, 'tools/scripts/vendor-downstream.sh'), 'utf8');
const mrepo = sh.slice(sh.indexOf('mrepo)'), sh.indexOf(';;', sh.indexOf('mrepo)')));
const vend = new Set([...mrepo.matchAll(/\$src\/([\w./-]+)/g)].map(m => m[1]).filter(p => !p.includes('$')));
// for f in template-lint js-tokens; do ... "$src/tools/$f.js"
for (const m of mrepo.matchAll(/for f in ([\w -]+); do\s*\n[^\n]*\$src\/tools\/\$f\.js/g)) {
    for (const f of m[1].trim().split(/\s+/)) vend.add(`tools/${f}.js`);
}

const missing = [];
for (const f of [...need].sort()) {
    if (!zip.has(f)) missing.push(`make-release-zips.js vdx-tools: ${f}`);
    if (!vend.has(f)) missing.push(`vendor-downstream.sh mrepo: ${f}`);
}
console.log(`tool closure: ${need.size} files (${[...need].sort().join(', ')})`);
if (missing.length) {
    for (const m of missing) console.log('MISSING ' + m);
    process.exit(1);
}
console.log('✓ tool closure: both lists cover it');
