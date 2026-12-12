#!/usr/bin/env node
// Getters that read a non-reactive field (1.3: getters are lazy - plan 2026-11-29-v1x-path D2).
// Getters are cached computeds created on FIRST READ. A getter whose dependencies are all
// non-reactive is re-run on every read; one that also reads state is cached and only re-runs when
// that state changes - so a getter that branches on `this._ready` (set in mounted(), say) can
// return a stale branch, and which of the two you get depends on where it is first read.
// Leads only: read each getter it lists.
//
//   node tools/scripts/getters.mjs <dir|file>...
import fs from 'fs'; import path from 'path';
import { maskStringsAndComments } from '../template-lint.js';

const REACTIVE = /^(state|props|stores|refs)$/;
function walk(p, out) {
    if (['node_modules', '.git', 'dist'].some(x => p.split(path.sep).includes(x))) return out;
    const st = fs.statSync(p);
    if (st.isDirectory()) for (const e of fs.readdirSync(p)) walk(path.join(p, e), out);
    else if (/\.(js|mjs)$/.test(p) && !/\.min\.js$/.test(p)) out.push(p);
    return out;
}
let hits = 0, getters = 0, refusedCount = 0;
const files = process.argv.slice(2).flatMap(a => walk(a, []));
for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    let masked;
    try { masked = maskStringsAndComments(src); } catch (e) {
        if (e.name !== 'TokenizeError') throw e;
        console.log(`${f}: refused - could not be tokenized (${e.message})`); refusedCount++; continue;
    }
    // names of getters and methods declared in the file: reading those is not a raw field read
    const members = new Set([...masked.matchAll(/^\s*(?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\(/gm)].map(m => m[1]));
    const re = /^\s*get\s+([A-Za-z_$][\w$]*)\s*\(\s*\)\s*\{/gm; let m;
    while ((m = re.exec(masked))) {
        getters++;
        let i = m.index + m[0].length, depth = 1;
        while (i < masked.length && depth) { if (masked[i] === '{') depth++; else if (masked[i] === '}') depth--; i++; }
        const body = masked.slice(m.index + m[0].length, i - 1);
        const fields = [...new Set([...body.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\b(?!\s*\()/g)].map(x => x[1]))]
            .filter(n => !REACTIVE.test(n) && !members.has(n));
        if (!fields.length) continue;
        const readsReactive = /\bthis\.(state|props|stores)\b/.test(body) || [...body.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\b/g)].some(x => members.has(x[1]) && x[1] !== m[1]);
        hits++;
        const line = src.slice(0, m.index).split('\n').length + (src.slice(m.index).match(/^\s*/)[0].split('\n').length - 1);
        console.log(`${f}:${line} get ${m[1]}() reads non-reactive ${fields.map(x => 'this.' + x).join(', ')}${readsReactive ? '  << also reads reactive state: cached, can go stale' : '  (no reactive read: re-runs every read)'}`);
    }
}
console.log(`# ${hits} of ${getters} getters in ${files.length} files read a non-reactive field`);
if (!files.length || refusedCount) process.exit(1);
