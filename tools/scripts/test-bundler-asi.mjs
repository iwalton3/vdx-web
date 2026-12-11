#!/usr/bin/env node
// bundler-esm.js's minifier keeps an ASI-significant newline that a comment hid between two
// class fields (the same fixture as test-optimize.mjs's class-asi; the bundler has its own copy
// of the minifier). dist/ holds no such shape, so the bundler's parse guard on dist/ proves
// nothing here: this bundles the fixture itself. No server.
//   node tools/scripts/test-bundler-asi.mjs [path/to/bundler-esm.js]
import { spawnSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUNDLER = path.resolve(process.argv[2] || path.join(HERE, '..', 'bundler-esm.js'));
const src = fs.readFileSync(path.join(HERE, 'fixtures/optimize/class-asi/a.js'), 'utf8')
    // standalone: no framework import, the class body is what is under test
    .replace(/^import .*\n/m, 'class Component {}\nconst html = (s) => s; const defineComponent = () => {};\n');
let pass = 0, fail = 0;
for (const flags of [['-c'], ['-s']]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vdx-bundler-asi-'));
    try {
        fs.mkdirSync(path.join(dir, 'lib'));
        fs.writeFileSync(path.join(dir, 'lib/entry.js'), src);
        const b = spawnSync(process.execPath, [BUNDLER, '-e', 'lib/entry.js', '-o', 'out.js', ...flags], { cwd: dir, encoding: 'utf8' });
        const out = path.join(dir, 'out.js');
        const r = fs.existsSync(out) ? spawnSync(process.execPath, ['--check', out], { encoding: 'utf8' }) : { status: 1, stderr: 'no output: ' + (b.stderr || b.stdout || '').split('\n').slice(-4).join(' | ') };
        const ok = b.status === 0 && r.status === 0;
        ok ? pass++ : fail++;
        console.log(`${ok ? '✓' : '✗'} bundler ${flags.join(' ')}: class fields and line-separated statements still parse${ok ? '' : '  -- ' + (r.stderr || '').split('\n').slice(0, 4).join(' | ')}`);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
console.log(`\n${pass} passed, ${fail} failed (${BUNDLER})`);
process.exit(fail ? 1 : 0);
