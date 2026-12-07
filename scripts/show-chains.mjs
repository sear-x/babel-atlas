// node scripts/show-chains.mjs word… — prints the shipped chain (public/data) for each word, via lemmas.
import { readFileSync } from 'node:fs';
const langs = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));
const lemmas = JSON.parse(readFileSync('public/data/lemmas.json', 'utf8'));
const files = {};
const file = (l) => (files[l] ??= (() => { try { return JSON.parse(readFileSync(`public/data/words/${/[a-z]/.test(l) ? l : '_'}.json`, 'utf8')); } catch { return {}; } })());
export function show(w) {
  let b = w;
  for (let i = 0; i < 3 && file(b[0])[b] === undefined && lemmas[b]; i++) b = lemmas[b];
  const v = file(b[0])[b];
  const head = b === w ? w : `${w} → ${b}`;
  if (v === undefined) return `${head}: (none)`;
  if (!Array.isArray(v)) return `${head}: ${typeof v === 'string' ? v : `[${v.kind}] ${v.note}`}`;
  return `${head}: ` + v.map((h) => `${langs[h[0]]?.name || h[0]} ${h[1]} [${h[2]}]${h[3] ? ` “${h[3]}”` : ''}`).join(' ← ');
}
for (const w of process.argv.slice(2)) console.log(show(w));
