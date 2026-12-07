// Phase 3 review round 1, item A1 (d): the early-stop report. Every chain of the top 10,000 words (every meaning)
// whose last step is in Middle or Old English, Old or Middle French, Anglo-Norman, a modern language or another
// language that is rarely a word's true origin. For each: the entry text after that last form, so a reader can
// see that the entry goes no further, and whether a base word could still carry it on. Also every chain whose
// steps are all uncertain (A5). Reads the shipped data; run after the data build.
//   node scripts/p3/early-stops.mjs  ->  data/p3/early-stops.md, data/p3/early-stops.json
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { STOP_LANGS } from './lib/continue.mjs';

const out = {};
for (const f of readdirSync('public/data/words')) Object.assign(out, JSON.parse(readFileSync('public/data/words/' + f, 'utf8')));
const lemmas = JSON.parse(readFileSync('public/data/lemmas.json', 'utf8'));
const langs = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));
const rows = readFileSync('data/chains-top10k.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const continued = new Map(readFileSync('data/raw/p3/continued.txt', 'utf8').split(/\r?\n/).filter(Boolean).map((l) => [l.split(':')[0], l]));
const chainsOf = (v) => (Array.isArray(v) ? [['', v]] : v && Array.isArray(v.s) ? v.s.filter((s) => Array.isArray(s.e)).map((s) => [s.l, s.e]) : []);
const stops = [], allUnc = [];
let cont1k = 0, cont10k = 0;
for (const r of rows) {
  const w = r.word;
  const v = out[w] ?? out[lemmas[w]];
  if (continued.has(w) || continued.has(lemmas[w])) { cont10k++; if (r.rank <= 1000) cont1k++; }
  for (const [label, ch] of chainsOf(v)) {
    const last = ch[ch.length - 1];
    if (ch.length && ch.every((h) => String(h[2]).includes('?'))) allUnc.push({ rank: r.rank, word: w, label, chain: ch.map((h) => h[0] + ' ' + h[1]).join(' < ') });
    if (!last || !STOP_LANGS.has(last[0]) || String(last[2]).includes('cal')) continue;
    const t = (r.text || '').replace(/\s+/g, ' ');
    const form = String(last[1]).replace(/^\*/, '');
    const at = t.indexOf(form);
    const after = at >= 0 ? t.slice(at, at + 220) : t.slice(0, 220);
    stops.push({ rank: r.rank, word: w, label, last: `${langs[last[0]]?.name ?? last[0]} ${last[1]}`, entry: after });
  }
}
const md = ['# Early stops in the top 10,000 (Phase 3 review A1 d)', '',
  `Chains continued by rule: ${cont10k} words of the top 10,000 (${cont1k} of the top 1,000); log data/raw/p3/continued.txt.`,
  `Chains that still end in one of those languages: ${stops.length} (${stops.filter((s) => s.rank <= 1000).length} in the top 1,000). Each line: the entry text from the last form on, which shows why the chain ends there.`, '',
  ...stops.map((s) => `- ${s.rank} **${s.word}**${s.label ? ` (${s.label})` : ''}: ends at ${s.last}. Entry: “${s.entry}”`), '',
  `## Chains whose every step is uncertain (A5): ${allUnc.length}`, '', ...allUnc.map((s) => `- ${s.rank} **${s.word}**${s.label ? ` (${s.label})` : ''}: ${s.chain}`)];
writeFileSync('data/p3/early-stops.md', md.join('\n') + '\n');
writeFileSync('data/p3/early-stops.json', JSON.stringify({ continued: cont10k, continued1k: cont1k, stops, allUncertain: allUnc }, null, 1));
console.log(`continued ${cont10k} (top 1,000: ${cont1k}); still ending early ${stops.length} (top 1,000: ${stops.filter((s) => s.rank <= 1000).length}); all-uncertain ${allUnc.length}`);
