// Phase 3: packs every chain-level problem the judges found (top 1,000 and development sentences) by the word
// whose chain must change (its base when it is looked up as one), with what the app shows, the judges' notes and
// the dictionary entries of the word, its base and every English word in its chain.
//   node scripts/p3/fix-pack.mjs  -> data/p3/fix/pack-N.md (+ pack-index.json)
import { readFileSync, writeFileSync, mkdirSync, createReadStream, readdirSync } from 'node:fs';
import { createInterface } from 'node:readline';

const J = JSON.parse(readFileSync('data/p3/judge-summary.json', 'utf8'));
const top = JSON.parse(readFileSync('data/p3/top1000-resolved.json', 'utf8'));
const dev = JSON.parse(readFileSync('data/p3/dev-resolved.json', 'utf8'));
const CHAIN = new Set(['INCOMPLETE', 'WRONG-CHAIN', 'OVERCONFIDENT', 'MISSING', 'UNSURE', 'WRONG-FAMILY', 'NAME-JOURNEY']);
const items = new Map(); // key word -> { shown:Set, notes:[] , spell:Set }
const add = (d, note) => {
  if (!d) return;
  const key = (d.part ? d.base : d.base || d.norm || d.text).toLowerCase();
  if (!items.has(key)) items.set(key, { shown: new Set(), notes: [], spell: new Set([key]) });
  const it = items.get(key);
  it.shown.add(`[${d.text}${d.base && d.base !== d.text ? ' → ' + d.base : ''}] family "${d.family}"${d.sense ? `; meaning "${d.sense}"` : ''}\n      ${d.note ? 'NOTE: ' + d.note : (d.steps || []).join('\n      ← ') || '(nothing)'}`);
  it.notes.push(note);
  for (const s of d.steps || []) { const m = s.match(/^English (\S+)/); if (m) it.spell.add(m[1].replace(/^-/, '-')); }
  for (const x of [d.norm, d.text]) if (x) it.spell.add(x.toLowerCase());
};
for (const r of J.top.bad) {
  const t = top.find((x) => x.rank === r.rank);
  for (const [who, v] of [['A', r.A], ['B', r.B]]) {
    if (!CHAIN.has(v.verdict)) continue;
    const d = t.resolved.find((x) => v.word && x.text.toLowerCase() === String(v.word).toLowerCase().replace(/ \(.*/, '')) || t.resolved[0];
    for (const dd of t.resolved.length > 1 && /\(/.test(v.word || '') ? t.resolved : [d]) add(dd, `top-1,000 #${r.rank} judge ${who}: ${v.verdict} — ${v.problem || ''}${v.fix ? ' FIX: ' + (typeof v.fix === 'string' ? v.fix : JSON.stringify(v.fix)) : ''}`);
  }
}
for (const s of J.dev.bad) {
  const ds = dev.find((x) => x.id === s.id);
  for (const v of s.bad) {
    if (!CHAIN.has(v.verdict)) continue;
    const w = String(v.word).toLowerCase();
    const inner = w.match(/\((.*)\)/)?.[1];
    const d = ds.words.find((x) => x.text.toLowerCase() === (inner || w) || (inner && x.base === inner)) || ds.words.find((x) => w.startsWith(x.text.toLowerCase()));
    add(d, `sentence ${s.id} "${s.text}": ${v.verdict} — ${v.problem || ''}${v.fix ? ' FIX: ' + v.fix : ''}`);
  }
}
const need = new Set();
for (const it of items.values()) for (const s of it.spell) { need.add(s); need.add(s[0].toUpperCase() + s.slice(1)); }
const entries = new Map();
const rl = createInterface({ input: createReadStream('data/raw/kaikki/slim.jsonl') });
for await (const l of rl) {
  if (!l.startsWith('{')) continue;
  const w = l.slice(6, l.indexOf('"', 6));
  if (!need.has(w)) continue;
  const o = JSON.parse(l);
  if (!entries.has(o.w)) entries.set(o.w, new Map());
  const m = entries.get(o.w);
  const key = o.n ?? '-';
  if (!m.has(key)) m.set(key, { pos: new Set(), glosses: [], text: o.x || '' });
  const e = m.get(key);
  e.pos.add(o.p);
  if (!e.text && o.x) e.text = o.x;
  for (const s of (o.s || []).slice(0, 2)) { const g = `(${o.p}) ${(s.g || '').slice(0, 100)}`; if (s.g && e.glosses.length < 3 && !e.glosses.includes(g)) e.glosses.push(g); }
}
const clean = (x) => x.replace(/^Etymology tree\n[\s\S]*?\n(?=\S[^\n]{60,})/, '').replace(/\n+/g, ' / ').slice(0, 1500);
const entryBlock = (sp) => {
  const m = entries.get(sp);
  if (!m) return null;
  return [`ENTRY "${sp}":`, ...[...m].slice(0, 6).flatMap(([n, e]) => [`  Etymology ${n} [${[...e.pos].join(', ')}] ${e.glosses.join(' | ')}`, `    text: ${clean(e.text) || '(none)'}`])].join('\n');
};
mkdirSync('data/p3/fix', { recursive: true });
const keys = [...items.keys()].sort();
const N = 6, per = Math.ceil(keys.length / N);
for (let k = 0; k < N; k++) {
  const part = keys.slice(k * per, (k + 1) * per);
  writeFileSync(`data/p3/fix/pack-${k + 1}.md`, part.map((key) => {
    const it = items.get(key);
    const sp = [...it.spell].flatMap((s) => [s, s[0].toUpperCase() + s.slice(1)]);
    return [`### ${key}`, 'SHOWN:', ...[...it.shown].map((x) => '  ' + x), 'JUDGES:', ...[...new Set(it.notes)].map((n) => '  - ' + n), ...[...new Set(sp)].map(entryBlock).filter(Boolean)].join('\n');
  }).join('\n\n') + '\n');
}
writeFileSync('data/p3/fix/pack-index.json', JSON.stringify(keys));
void readdirSync;
console.log(`${keys.length} words to fix, ${N} packs`);
