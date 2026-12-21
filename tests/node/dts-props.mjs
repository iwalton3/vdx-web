// lib/componentlib.d.ts types each cl-* element's props under the names the component declares. A member
// spelled in another case (`renderitem` for renderItem) is no prop: assigning it from TypeScript compiles
// and sets nothing. For each Cl*Props interface HTMLElementTagNameMap gives a tag, a member whose lowercase
// is a declared prop's lowercase but whose case differs fails. A member matching no prop is not judged
// (events, methods, documented extras). The declared props are the template lint's registry over ui/.
//
//   node tests/node/dts-props.mjs [tree]   (the tree: run it red on a scratch copy)

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const { buildRegistry } = await import(pathToFileURL(join(ROOT, 'tools', 'template-lint.js')).href);

const walk = (d, out = []) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory()) walk(p, out); else if (p.endsWith('.js')) out.push(p);
    }
    return out;
};
const registry = buildRegistry(walk(join(ROOT, 'ui')).map(p => ({ path: p, content: readFileSync(p, 'utf8') })));

const dts = readFileSync(join(ROOT, 'lib', 'componentlib.d.ts'), 'utf8');
const lineAt = (i) => dts.slice(0, i).split('\n').length;
const ifaces = new Map();   // name -> [{ member, line }]
for (const m of dts.matchAll(/export interface (\w+)[^{]*\{([\s\S]*?)\n\}/g)) {
    const body = m.index + m[0].indexOf('{') + 1;
    ifaces.set(m[1], [...m[2].matchAll(/^\s{2}(?:readonly )?['"]?([\w-]+)['"]?\??:/gm)]
        .map(x => ({ member: x[1], line: lineAt(body + x.index) })));
}

const failures = [];
let tags = 0;
for (const [, tag, rest] of dts.matchAll(/'(cl-[\w-]+)': HTMLElement((?: & \w+)+);/g)) {
    const entry = registry.byTag.get(tag);
    if (!entry || entry.harvest.opaque) continue;
    tags++;
    const byLower = new Map([...entry.harvest.props].map(p => [p.toLowerCase(), p]));
    for (const name of rest.match(/\w+/g).filter(n => /^Cl\w*Props$/.test(n))) {
        for (const { member, line } of ifaces.get(name) || []) {
            const declared = byLower.get(member.toLowerCase());
            if (declared && declared !== member) failures.push(`lib/componentlib.d.ts:${line} ${name}.${member} - <${tag}> declares "${declared}"`);
        }
    }
}

if (tags === 0) {
    console.log('✗ dts-props: no tag of HTMLElementTagNameMap matched a registered component - the check read nothing');
    process.exit(1);
}
for (const f of failures) console.log('✗ ' + f);
if (failures.length) { console.log(`✗ dts-props: ${failures.length} member(s) typed in another case than declared, ${tags} tags`); process.exit(1); }
console.log(`✓ dts-props: ${tags} tags, every typed prop spelled as declared`);
