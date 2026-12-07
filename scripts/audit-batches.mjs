// Audit helper (PLAN.md P2.3 items 4 and 5): writes words with their built chains and their own Wiktionary
// etymology text into readable batch files, so each can be judged against the text.
//   node scripts/audit-batches.mjs top3000 <batches>             -> data/raw/audit/top3000-NN.md
//   node scripts/audit-batches.mjs sample <from> <to> <n> <seed> <name>
//        -> data/<name>-words.json (the seeded sample) and data/raw/audit/<name>-NN.md (one batch)
// Reads data/chains-top10k.jsonl (written by scripts/build-data.mjs) and data/languages.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const LANGS = JSON.parse(readFileSync('data/languages.json', 'utf8'));
const rows = readFileSync('data/chains-top10k.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const REL = { inh: 'inherited', bor: 'borrowed', cal: 'modelled on (calque)', root: 'built from the English word' };

export function showChain(chain) {
  if (chain == null) return 'NOTHING SHOWN (word unresolved)';
  if (typeof chain === 'string') return `NOTE: origin ${chain}`;
  if (!Array.isArray(chain)) return `NOTE (${chain.kind}): "${chain.note}"`;
  return chain
    .map(([code, form, rel, gloss]) => {
      const r = String(rel);
      const base = r.replace(/[~?]+$/, '');
      const extra = [r.includes('~') ? 'ULTIMATELY: steps in between left out' : '', r.includes('?') ? 'UNCERTAIN' : ''].filter(Boolean).join(', ');
      return `${LANGS[code]?.name ?? code} [${code}] ${form}${gloss ? ` (“${gloss}”)` : ''} — ${REL[base] ?? base}${extra ? ` — ${extra}` : ''}`;
    })
    .join('\n      ← ');
}

function block(r, n) {
  const lines = [`### ${n}. ${r.word}   (rank ${r.rank})`];
  if (r.base && r.base !== r.word) lines.push(`Looked up as: **${r.base}** (the app shows ${r.base}'s history for ${r.word})`);
  if (r.override) lines.push('Hand-written override (data/overrides.json), not built automatically.');
  if (r.senses?.length) lines.push(`Meanings of the etymology used: ${[...new Set(r.senses)].slice(0, 3).map((s) => s.slice(0, 90)).join(' | ')}`);
  if (r.others?.length) lines.push(`Other etymologies of this spelling (first meaning each): ${r.others.map((s) => s.slice(0, 70)).join(' | ')}`);
  lines.push(`SHOWN:  ${showChain(r.chain)}`);
  lines.push(`ENTRY TEXT: ${(r.text ?? '(none)').replace(/^Etymology tree\n[\s\S]*?\n(?=\S[^\n]{60,})/, '').replace(/\n+/g, ' / ').slice(0, 1300)}`);
  return lines.join('\n');
}

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

mkdirSync('data/raw/audit', { recursive: true });
const mode = process.argv[2];
if (mode === 'top3000') {
  const nb = Number(process.argv[3] || 12);
  const top = rows.filter((r) => r.rank <= 3000);
  // a word looked up through another top-3,000 word is judged with that word; list only the mapping
  const seen = new Set();
  const own = [];
  const mapped = [];
  for (const r of top) {
    const key = r.base ?? r.word;
    if (r.base && r.base !== r.word && top.some((x) => x.word === r.base)) { mapped.push(r); continue; }
    if (seen.has(key)) { mapped.push(r); continue; }
    seen.add(key);
    own.push(r);
  }
  const per = Math.ceil(own.length / nb);
  for (let b = 0; b < nb; b++) {
    const part = own.slice(b * per, (b + 1) * per);
    writeFileSync(`data/raw/audit/top3000-${String(b + 1).padStart(2, '0')}.md`, part.map((r, i) => block(r, b * per + i + 1)).join('\n\n') + '\n');
  }
  writeFileSync('data/raw/audit/top3000-mapped.md', mapped.map((r) => `${r.rank}. ${r.word} -> ${r.base ?? '(none)'}`).join('\n') + '\n');
  console.log(`${own.length} words in ${nb} batches of up to ${per}; ${mapped.length} words looked up through another word (data/raw/audit/top3000-mapped.md)`);
} else if (mode === 'range') {
  // node scripts/audit-batches.mjs range <from> <to> <perBatch> <name>  -> data/raw/audit/<name>-NN.md + <name>-mapped.md
  const [from, to, per, name] = [Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]), process.argv[6]];
  const part = rows.filter((r) => r.rank >= from && r.rank <= to && !r.word.includes("'"));
  const seen = new Set();
  const own = [];
  const mapped = [];
  for (const r of part) {
    if (r.base && r.base !== r.word) { mapped.push(r); continue; }
    if (seen.has(r.word)) continue;
    seen.add(r.word);
    own.push(r);
  }
  const nb = Math.ceil(own.length / per);
  for (let b = 0; b < nb; b++) writeFileSync(`data/raw/audit/${name}-${String(b + 1).padStart(2, '0')}.md`, own.slice(b * per, (b + 1) * per).map((r, i) => block(r, b * per + i + 1)).join('\n\n') + '\n');
  writeFileSync(`data/raw/audit/${name}-mapped.md`, mapped.map((r) => `${r.rank}. ${r.word} -> ${r.base ?? '(none)'}`).join('\n') + '\n');
  console.log(`${own.length} words in ${nb} batches; ${mapped.length} mapped`);
} else if (mode === 'overrides') {
  // every hand-corrected word that appears in the top 10,000, with its own entry text
  const O = JSON.parse(readFileSync('data/overrides.json', 'utf8'));
  const list = rows.filter((r) => r.override && r.base === r.word && O[r.word] !== undefined);
  writeFileSync('data/raw/audit/overrides.md', list.map((r, i) => block(r, i + 1)).join('\n\n') + '\n');
  console.log(`${list.length} overridden words in the top 10,000 -> data/raw/audit/overrides.md`);
} else if (mode === 'sample') {
  const [from, to, n, seed, name] = [Number(process.argv[3]), Number(process.argv[4]), Number(process.argv[5]), Number(process.argv[6]), process.argv[7]];
  // contractions (it's, don't) are split into two words by the app, so they are not drawn
  const pool = rows.filter((r) => r.rank >= from && r.rank <= to && !r.word.includes("'"));
  const rnd = rng(seed);
  const pick = [];
  const used = new Set();
  while (pick.length < n && used.size < pool.length) {
    const i = Math.floor(rnd() * pool.length);
    if (used.has(i)) continue;
    used.add(i);
    pick.push(pool[i]);
  }
  pick.sort((a, b) => a.rank - b.rank);
  writeFileSync(`data/${name}-words.json`, JSON.stringify({ _about: `Seeded sample (seed ${seed}) of ${n} words from ranks ${from}-${to}, drawn after fixing stopped.`, words: pick.map((r) => ({ rank: r.rank, word: r.word, base: r.base, chain: r.chain })) }, null, 1));
  writeFileSync(`data/raw/audit/${name}.md`, pick.map((r, i) => block(r, i + 1)).join('\n\n') + '\n');
  console.log(`${pick.length} words -> data/${name}-words.json, data/raw/audit/${name}.md`);
}
