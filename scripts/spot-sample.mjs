// Review round 1 (6d): picks 60 seeded-random words from the top 5,000 that have a shipped chain and
// no hand override (and were not in the first 30-word spot check), and prints their chains.
// Usage: node scripts/spot-sample.mjs [seed] [count] [outfile]  (default: 2026 60 data/spot-check-r1-sample.json)
// A second, fresh sample (different seed) also skips every word of the first one.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const seed0 = Number(process.argv[2] || 2026);
const COUNT = Number(process.argv[3] || 60);
const OUT = process.argv[4] || 'data/spot-check-r1-sample.json';
const FIRST60 = 'data/spot-check-r1-sample.json';
const earlier = OUT !== FIRST60 && existsSync(FIRST60) ? new Set(JSON.parse(readFileSync(FIRST60, 'utf8')).map((o) => o.word)) : new Set();
const words = readFileSync('data/wordlist.txt', 'utf8').trim().split(/\r?\n/).slice(0, 5000);
const over = JSON.parse(readFileSync('data/overrides.json', 'utf8'));
const first = new Set([...readFileSync('data/spot-check.md', 'utf8').matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]));
const langs = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));
const cache = {};
const chain = (w) => (cache[w[0]] ||= JSON.parse(readFileSync(`public/data/words/${w[0]}.json`, 'utf8')))[w];
let s = seed0;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pool = words.filter((w) => /^[a-z]/.test(w) && !(w in over) && !first.has(w) && !earlier.has(w) && Array.isArray(chain(w)));
const pick = [];
while (pick.length < COUNT) {
  const w = pool[Math.floor(rnd() * pool.length)];
  if (!pick.includes(w)) pick.push(w);
}
const out = pick.map((w) => ({ word: w, chain: chain(w).map((h) => `${h[1]} (${h[2] === 'root' ? 'English word' : langs[h[0]]?.name ?? h[0]}${h[2].endsWith('?') ? ', uncertain' : ''})`).join(' ← ') }));
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log(out.map((o) => `${o.word}: ${o.chain}`).join('\n'));
