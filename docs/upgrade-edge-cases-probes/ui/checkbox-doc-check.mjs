// Compares checkbox-matrix.<tree>.out against the componentlib.md cl-checkbox paragraph (non-binary rows).
import fs from 'node:fs';
const f = process.argv[2]; const t = fs.readFileSync(f, 'utf8'); const j = JSON.parse(t.slice(t.indexOf('{')));
let bad = 0, n = 0;
for (const [k, got] of Object.entries(j)) {
  const m = k.match(/binary=(\w+) value=(.*) cbv=(.*) checked=(\w+)/); if (m[1] !== 'false') continue; n++;
  const value = m[2] === 'undef' ? undefined : JSON.parse(m[2]), cbv = JSON.parse(m[3]), checked = m[4] === 'true';
  let doc;
  if (typeof value === 'boolean') doc = value;                       // "A boolean value decides by itself"
  else if (cbv !== '') doc = (value === null || value === undefined) ? checked : value === cbv;  // "checkbox-value set"
  else doc = value === '' ? true : checked;                           // "unset: value='' ticked, other value -> checked"
  if (doc !== got) { bad++; console.log('MISMATCH', k, 'doc', doc, 'got', got); }
}
console.log(`${n} non-binary cells, ${bad} differ from the doc paragraph`);
