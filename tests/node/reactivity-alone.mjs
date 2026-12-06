// node tests/node/reactivity-alone.mjs [tree]
// reactivity.js loaded alone (no component.js) is not a supported entry (owner: "Not supported");
// this file exists because the node probes load it that way, so a loop must still end there. An
// effect loop ends in exactly one stop, thrown on a timer (nothing collects it), and nextRender()
// resolves. Exits 1 otherwise.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const tree = path.resolve(process.argv[2] || path.join(path.dirname(new URL(import.meta.url).pathname), '../..'));
const { reactive, createEffect, collectUpdateErrors, nextRender } =
    await import(pathToFileURL(path.join(tree, 'lib/core/reactivity.js')).href);

const uncaught = [];
// only the timer throw is expected here; anything else is this script's own failure
process.on('uncaughtException', e => { if (!String(e.message).startsWith('[VDX]')) { console.error(e); process.exit(2); } uncaught.push(e.message); });
const ow = console.warn, oe = console.error;
console.warn = () => {}; console.error = () => {};   // the yield and escalation lines

const s = reactive({ n: 0 });
let effect;
const collected = collectUpdateErrors(() => {
    effect = createEffect(() => { if (s.n) s.n = s.n + 1; });
    s.n = 1;
}, true);

let resolved = false;
nextRender().then(() => { resolved = true; });
const t0 = performance.now();
while (!(uncaught.length && resolved) && performance.now() - t0 < 3000) await new Promise(r => setTimeout(r, 10));
const ms = Math.round(performance.now() - t0);
await new Promise(r => setTimeout(r, 100));   // a second stop would land here
effect.dispose();
console.warn = ow; console.error = oe;

const stops = uncaught.filter(m => m.startsWith('[VDX] loop stopped'));
const ok = stops.length === 1 && stops.length === uncaught.length && resolved && !collected;
console.log(ok ? 'ok   ' : 'FAIL ', `timer stops ${stops.length} (uncaught ${uncaught.length}), nextRender resolved ${resolved}, collected ${collected ? 'yes' : 'no'}, ${ms}ms`);
if (uncaught.length) console.log('     ', uncaught.map(m => m.slice(0, 70)).join(' | '));
process.exit(ok ? 0 : 1);
