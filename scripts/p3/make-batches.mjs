// Phase 3 (P3.2 items 1-2): turns the decision inputs written by `P3_DUMP=1 npm run data`
// (data/raw/p3/multi.jsonl, inflections.jsonl) into compact text batches for the Sonnet judges.
// Output: data/raw/p3/batches/{m,i}-NN.txt. Decisions come back as data/raw/p3/decisions/{m,i}-NN.jsonl.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const multi = read('data/raw/p3/multi.jsonl');
const infl = read('data/raw/p3/inflections.jsonl');
const multiSet = new Set(multi.map((r) => r.word));
const SIZE = +(process.env.SIZE || 75);
mkdirSync('data/raw/p3/batches', { recursive: true });

const fmtShipped = (v) => (v == null ? '(nothing)' : Array.isArray(v) ? v.map((h) => `${h[0]}:${h[1]}`).join(' < ') : typeof v === 'string' ? v : v.note || JSON.stringify(v));
const fmtG = (g, tag = 'G') => {
  const pos = Object.entries(g.pos).map(([p, n]) => `${p} ${n}`).join(', ');
  return `${tag} ${g.spelling !== undefined ? g.spelling + ':' : ''}${g.key} [${pos}${g.flags ? '; ' + g.flags : ''}]\n   meanings: ${g.glosses.join(' | ')}\n   origin text: ${g.text || '(none)'}\n   chain: ${g.chain || '(none)'}`;
};

function multiBlock(r) {
  const lines = [`### ${r.word} (rank ${r.rank}) — app currently shows: ${fmtShipped(r.shipped)}${r.lemma ? ` (via lemma ${r.lemma})` : ''}`];
  for (const g of r.groups) lines.push(fmtG(g));
  for (const g of r.capitalised.filter((g) => !g.flags || g.flags === 'name')) lines.push(fmtG(g, 'CAP'));
  return lines.join('\n');
}
function inflBlock(r) {
  const base = r.lemma || r.via || r.formOf?.base;
  const lines = [`### ${r.word} (rank ${r.rank}) — a form of "${base}"${r.formOf ? ` (${r.formOf.pos} form)` : ''}; app currently shows: ${r.lemma ? `the base ${r.lemma}: ${fmtShipped(r.baseShipped)}` : `its own entry: ${fmtShipped(r.shipped)}`}`];
  for (const g of r.groups.filter((g) => g.flags !== 'name')) lines.push(fmtG(g, 'OWN'));
  for (const g of r.baseGroups) lines.push(fmtG(g, `BASE ${base}`));
  return lines.join('\n');
}

const real = (g) => !g.flags || (g.flags === 'form' && g.text.length > 30 && g.chain);
const inflSel = infl.filter((r) => r.groups.some((g) => !g.flags) || r.baseGroups.filter((g) => !g.flags).length >= 2);
void real; void multiSet;
const write = (prefix, rows, fmt) => {
  let n = 0;
  for (let i = 0; i < rows.length; i += SIZE) {
    const id = `${prefix}-${String(++n).padStart(2, '0')}`;
    writeFileSync(`data/raw/p3/batches/${id}.txt`, rows.slice(i, i + SIZE).map(fmt).join('\n\n') + '\n');
  }
  return n;
};
const nm = write('m', multi, multiBlock);
const ni = write('i', inflSel, inflBlock);
console.log(`batches: ${nm} multi-origin (${multi.length} words), ${ni} inflection (${inflSel.length} forms), ${SIZE} per batch`);
