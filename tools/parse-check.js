/**
 * Does this JavaScript parse? Shared by bundler-esm.js and optimize.js, so a tool
 * never writes output that a browser refuses at load.
 *
 * Checked as a module: `node --check` on a .js path reads CommonJS and has let
 * comma-separated class members through that a module refuses. A file with no
 * import/export may be a classic script (a service worker, a legacy page script),
 * so if it fails as a module it is tried as a script before it counts as broken.
 *
 * Returns null when it parses, else the parser's error line.
 */
import fs from 'fs';
import { execFileSync } from 'child_process';

function check(content, probe) {
    fs.writeFileSync(probe, content);
    try {
        execFileSync(process.execPath, ['--check', probe], { stdio: 'pipe' });
        return null;
    } catch (e) {
        return String(e.stderr || e.message).trim().split('\n').filter(l => /Error/.test(l)).join(' ') || 'does not parse';
    } finally {
        fs.unlinkSync(probe);
    }
}

export function parseError(content, file) {
    const asModule = check(content, file + '.check.mjs');
    if (!asModule || /^\s*(import|export)\b/m.test(content)) return asModule;
    return check(content, file + '.check.cjs') ? asModule : null;
}
