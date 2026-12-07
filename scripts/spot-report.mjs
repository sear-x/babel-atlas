// Review round 1 (6d): writes data/spot-check-r1.md from the two samples and the hand verdicts in
// data/spot-check-r1-verdicts.json (checked against each word's current English Wiktionary etymology).
import { readFileSync, writeFileSync } from 'node:fs';
const V = JSON.parse(readFileSync('data/spot-check-r1-verdicts.json', 'utf8'));
const langs = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));
const lemmas = JSON.parse(readFileSync('public/data/lemmas.json', 'utf8'));
const cache = {};
const entry = (w) => { try { return (cache[w[0]] ||= JSON.parse(readFileSync(`public/data/words/${w[0]}.json`, 'utf8')))[w]; } catch { return undefined; } };
const now = (w) => {
  const e = entry(w) ?? entry(lemmas[w] ?? '') ?? (w.endsWith('ical') ? entry(w.slice(0, -2)) : undefined);
  if (!Array.isArray(e)) return e ?? '(not in data: stays in England)';
  return e.map((h) => `${h[1]} (${h[2] === 'root' ? 'English word' : langs[h[0]]?.name ?? h[0]}${h[2].endsWith('?') ? ', uncertain' : ''})`).join(' ← ');
};
const section = (title, file, verdicts) => {
  const sample = JSON.parse(readFileSync(file, 'utf8'));
  const rows = sample.map(({ word, chain }) => {
    const v = verdicts[word] || { v: 'ok' };
    const after = now(word);
    return `| ${word} | ${v.v} | ${chain.replace(/\|/g, '/')} | ${v.note ? v.note.replace(/\|/g, '/') : ''} | ${after === chain ? 'same' : after.replace(/\|/g, '/')} |`;
  });
  const n = (k) => sample.filter((s) => (verdicts[s.word]?.v || 'ok') === k).length;
  return [`## ${title}`, '', `${sample.length} words: ${n('ok')} right, ${n('doubtful')} doubtful or incomplete, ${n('wrong')} wrong (${((n('wrong') / sample.length) * 100).toFixed(0)}% wrong).`, '',
    '| word | verdict | chain when checked | Wiktionary says | chain now |', '|---|---|---|---|---|', ...rows, ''].join('\n');
};
writeFileSync('data/spot-check-r1.md', ['# Spot check, review round 1', '', V._about, '',
  section('Sample A: 60 random top-5,000 words (seed 2026), checked before the fixes', 'data/spot-check-r1-sample.json', V.A),
  section('Sample B: 30 fresh random top-5,000 words (seed 77), checked after the sample-A fixes', 'data/spot-check-r1-fresh.json', V.B)].join('\n'));
console.log('wrote data/spot-check-r1.md');
