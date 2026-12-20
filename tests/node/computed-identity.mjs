/**
 * computed() identity fuzz: random graphs of computeds (branches, getters that throw, getters that
 * write what they read or another source, diamonds) under random writes, flushes and outside reads.
 * Everything observed - effect values, getter run counts, each computed's _depCount() after every
 * step - goes into one hash, pinned below for both key modes (an array and a plain object).
 *
 * A changed hash means computed() or createEffect behaves differently somewhere in 2000 graphs.
 * If the change is on purpose, re-pin both hashes and give the reason in the commit. Origin: the
 * deferred() getter restart (triage/2026-12-19-v1-4-deferred-review, fable-d1/fuzz.mjs) changed
 * how a dirty computed held its sources, and only this fuzz saw it on pages without deferred().
 *
 *     node tests/node/computed-identity.mjs [tree]      # tree: another checkout, default this one
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PINNED = {
    array: 'f77ca42d0d4ed5e1ebf11007911479ba04276733',
    object: '7319effaa2922ee55778075cbdb9d744f057c70c',
};
const SEEDS = 1000;
const here = fileURLToPath(import.meta.url);
const tree = path.resolve(process.argv[2] || path.join(path.dirname(here), '..', '..'));

if (process.env.VDX_IDENTITY_MODE) {
    // One mode per process: the module's own state then starts the same as when the hashes were pinned.
    console.log(await run(process.env.VDX_IDENTITY_MODE === 'object'));
} else {
    let failed = 0;
    for (const mode of Object.keys(PINNED)) {
        const r = spawnSync(process.execPath, [here, tree],
            { encoding: 'utf8', env: { ...process.env, VDX_IDENTITY_MODE: mode } });
        const got = (r.stdout || '').trim();
        if (r.status !== 0 || got !== PINNED[mode]) {
            failed++;
            console.error(`✗ computed-identity (${mode} keys): got ${got || '(nothing)'}, pinned ${PINNED[mode]}`);
            if (r.stderr) console.error(r.stderr.trim());
        }
    }
    if (failed) {
        console.error('computed() or createEffect behaves differently on these graphs. If that is on purpose,\n'
            + 're-pin both hashes in tests/node/computed-identity.mjs and give the reason in the commit.');
        process.exit(1);
    }
    console.log(`✓ computed-identity: ${SEEDS} graphs x 2 key modes match the pinned hashes`);
}

async function run(objectKeys) {
    const R = await import(pathToFileURL(path.join(tree, 'lib/core/reactivity.js')).href);
    R.setEffectErrorHandler(() => {});
    const h = createHash('sha1');
    for (let seed = 1; seed <= SEEDS; seed++) {
        let x = seed * 2654435761 >>> 0;
        const rnd = (n) => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x % n; };
        const NS = 4, s = R.reactive({ v: objectKeys ? { 0: 0, 1: 1, 2: 2, 3: 3 } : [0, 1, 2, 3], cache: {} });
        const comps = [], log = [];
        const NC = 3 + rnd(6);
        for (let i = 0; i < NC; i++) {
            const kind = rnd(6), a = rnd(NS), b = rnd(NS), lower = comps.slice();
            const p = lower.length ? lower[rnd(lower.length)] : null, q = lower.length ? lower[rnd(lower.length)] : null;
            let runs = 0;
            const c = R.computed(() => {
                runs++;
                switch (kind) {
                    case 0: return s.v[a] + s.v[b];
                    case 1: return (s.v[a] % 2 ? (p ? p.c.get() : s.v[b]) : (q ? q.c.get() : 7)) + 1;
                    case 2: { const n = p ? p.c.get() : s.v[a]; if (n % 3 === 1) throw new Error('t'); return n; }
                    case 3: { const k = s.v[a]; if (!s.cache[k]) s.cache[k] = k * 10; return s.cache[k]; }
                    case 4: return (p ? p.c.get() : 0) + (q ? q.c.get() : 0) + s.v[a];
                    default: { const n = s.v[a]; if (n % 4 === 0) s.v[b] = (s.v[b] + 1) % 9; return n; }
                }
            });
            comps.push({ c, runs: () => runs });
        }
        const effs = [];
        for (let i = 0, n = 1 + rnd(4); i < n; i++) {
            const t = comps[rnd(NC)], u = comps[rnd(NC)], id = i;
            effs.push(R.createEffect(() => {
                let v;
                try { v = t.c.get() + (s.v[0] % 2 ? u.c.get() : 0); } catch { v = 'E'; }
                log.push(id + ':' + v);
            }));
        }
        const tryFlush = () => { try { R.flushEffects(); } catch { log.push('flush threw'); } };
        tryFlush();
        for (let step = 0; step < 40; step++) {
            const op = rnd(10);
            if (op < 5) { s.v[rnd(NS)] = rnd(9); }
            else if (op < 8) { tryFlush(); }
            else if (op < 9) { try { log.push('r' + comps[rnd(NC)].c.get()); } catch { log.push('rE'); } }
            else { s.v[rnd(NS)] = rnd(9); s.v[rnd(NS)] = rnd(9); }
            log.push('d' + comps.map(k => k.c._depCount()).join(',') + ' n' + comps.map(k => k.runs()).join(','));
        }
        tryFlush(); log.push('end');
        h.update(log.join('|'));
        for (const e of effs) e.dispose();
        for (const k of comps) k.c.dispose();
        await new Promise(r => setImmediate(r));
    }
    return h.digest('hex');
}
