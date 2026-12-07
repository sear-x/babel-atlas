// node scripts/audit-view.mjs <from> <to> <n> <seed> — prints n random words from ranks [from,to] with chain and entry text
import { readFileSync } from 'node:fs';
const langs = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));
const rows = readFileSync('data/chains-top10k.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const [from, to, n, seed0] = process.argv.slice(2).map(Number);
let seed = seed0 || 1;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pool = rows.filter((r) => r.rank >= from && r.rank <= to);
const pick = [];
while (pick.length < n && pool.length) pick.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
export const fmt = (v) => !v ? '(none)' : !Array.isArray(v) ? (typeof v === 'string' ? v : `[${v.kind}] ${v.note}`) : v.map((h) => `${langs[h[0]]?.name || h[0]} ${h[1]} [${h[2]}]`).join(' ← ');
for (const r of pick) console.log(`#${r.rank} ${r.word}${r.base && r.base !== r.word ? ' → ' + r.base : ''}${r.override ? ' (override)' : ''} {${r.group}/${r.groups}}\n  CHAIN: ${fmt(r.chain)}\n  TEXT: ${(r.text || '').replace(/\s+/g, ' ').slice(0, 420)}`);
