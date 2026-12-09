import fs from 'node:fs';
const load = f => { const t = fs.readFileSync(f, 'utf8'); return JSON.parse(t.slice(t.indexOf('{'))); };
const a = load(process.argv[2]), b = load(process.argv[3]);   // a = 1.2, b = 1.3
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
  const x = a[k], y = b[k];
  if (!Array.isArray(x) || !Array.isArray(y)) { if (JSON.stringify(x) !== JSON.stringify(y)) console.log(k, '1.2:', JSON.stringify(x)?.slice(0,80), '1.3:', JSON.stringify(y)?.slice(0,80)); continue; }
  const gone = x.filter(n => !y.includes(n)), added = y.filter(n => !x.includes(n));
  if (gone.length || added.length) console.log(k, '| gone:', gone.join(', ') || '-', '| added:', added.join(', ') || '-');
}
