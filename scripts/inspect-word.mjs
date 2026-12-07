// Debug helper: node scripts/inspect-word.mjs word [word…] — shows the etymology groups, the chosen one,
// the candidate steps and the built chain, straight from the kaikki slim cache.
import { readFileSync } from 'node:fs';
import { loadKaikki } from './lib/kaikki.mjs';
import { candidates, chainFromEntry, splitTree } from './lib/chain.mjs';
const LANGS = JSON.parse(readFileSync('data/languages.json', 'utf8'));
const E = await loadKaikki('data/raw/kaikki/kaikki.org-dictionary-English.jsonl.gz', 'data/raw/kaikki/slim.jsonl');
const want = new Set(process.argv.slice(2));
const names = new Map();
for (const [c, L] of Object.entries(LANGS)) if (L.name) { names.set(L.name, c); for (const a of L.aliases || []) names.set(a, c); }
const nameToCode = { byLength: [...names].sort((a, b) => b[0].length - a[0].length) };
for (const e of E) {
  if (!want.has(e.w)) continue;
  const { prose } = splitTree(e.x || '', e.w);
  console.log(`\n=== ${e.w} [${e.p}] ety#${e.n}  senses ${e.k}: ${e.s.slice(0, 2).map((s) => s.g.slice(0, 60) + (s.t ? ' {' + s.t.join(',') + '}' : '')).join(' | ')}`);
  console.log('TEXT: ' + prose.slice(0, 500).replace(/\n/g, ' / '));
  console.log('TPL : ' + e.T.filter((t) => t[0] !== 'ety' && t[0] !== 'etymon').map((t) => `${t[0]}(${Object.values(t[1]).slice(1, 3).join(',')})`).join(' '));
  const { cands } = candidates(e, nameToCode);
  console.log('CAND: ' + cands.map((c) => `${c.kind}:${c.code}:${c.term}@${c.start}`).join('  '));
  const { hops, stoppedBy } = chainFromEntry(e, nameToCode, LANGS);
  console.log('CHAIN: ' + hops.map((h) => `${h.code} ${h.form} [${h.rel}${h.ult ? '~' : ''}${h.uncertain ? '?' : ''}]`).join(' ← ') + `   (stop: ${stoppedBy})`);
}
