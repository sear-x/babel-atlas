// Lists language names reachable in chains from the word list, by frequency (for curating languages.json).
import { readFileSync, writeFileSync } from 'node:fs';
import { loadIndex, buildKeyMap, pageKey } from './lib/index.mjs';
const { entries } = await loadIndex('data/raw/etymology.csv.gz', 'data/raw/cache/index.v9');
const byKey = buildKeyMap(entries);
const words = readFileSync('data/wordlist.txt', 'utf8').trim().split(/\r?\n/);
const counts = new Map();
let hit = 0;
for (const w of words) {
  const id = byKey.get(pageKey('English', w));
  if (!id) continue;
  hit++;
  const seen = new Set();
  const visit = (ent, depth) => {
    for (const [rel, relId, relLang, relTerm] of ent.e) {
      if (!['inh', 'bor', 'der'].includes(rel)) continue;
      if (!seen.has(relLang)) { seen.add(relLang); counts.set(relLang, (counts.get(relLang) || 0) + 1); }
      if (depth < 2) { const n = entries.get(relId) || entries.get(byKey.get(pageKey(relLang, relTerm))); if (n) visit(n, depth + 1); }
    }
  };
  visit(entries.get(id), 0);
}
const list = [...counts].sort((a, b) => b[1] - a[1]);
writeFileSync('data/raw/cache/lang-counts.tsv', list.map((r) => r.join('\t')).join('\n'));
console.log('words with an English entry:', hit, '/', words.length, ' languages:', list.length);
console.log(list.filter((r) => r[1] >= 3).length, 'languages with >=3 words');
