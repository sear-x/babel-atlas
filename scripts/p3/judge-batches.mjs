// Phase 3 (P3.4 gate part 1, P3.5): batch files for the two independent Sonnet judges.
//   1. npx vitest run --config scripts/p3/vitest.config.ts      (writes data/p3/dev-resolved.json, top1000-resolved.json)
//   2. node scripts/p3/judge-batches.mjs                          (writes data/p3/judge/{t,s}-NN.md)
// t-NN: the top 1,000 words, each alone, as the app shows them, beside every etymology of the spelling (and of the
//       base it is looked up as, its compound parts and the capitalised spelling) from the Wiktionary extract.
// s-NN: the 220 development sentences, every word as shown in that sentence, with the same entries in an appendix.
// Instructions for the judges: scripts/p3/JUDGE-WORDS.md. Verdicts come back as data/p3/judge/{A,B}-{t,s}-NN.jsonl.
import { readFileSync, writeFileSync, mkdirSync, createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

// planner review round 1: TOP_IN / DEV_IN choose the inputs (DEV_IN=none: no sentences; TOP_IN=none: no words),
// PRE the file prefix, FULL=1 judges everything again (the strict re-measure)
const top = process.env.TOP_IN === 'none' ? [] : JSON.parse(readFileSync(process.env.TOP_IN || 'data/p3/top1000-resolved.json', 'utf8'));
const dev = process.env.DEV_IN === 'none' ? [] : JSON.parse(readFileSync(process.env.DEV_IN || 'data/p3/dev-resolved.json', 'utf8'));
const OUT = 'data/p3/judge';
// ROUND=2 (or later): only what can have changed since the previous round is judged again: words whose display
// changed (against data/p3/judge/round<N-1>/) and every word or sentence flagged in that round
const ROUND = +(process.env.ROUND || 1);
const PRE = process.env.PRE ?? (ROUND > 1 ? `r${ROUND}-` : '');
let topSel = top, devSel = dev;
if (ROUND > 1 && !process.env.FULL) {
  const prevDir = `data/p3/judge/round${ROUND - 1}`;
  const prevTop = JSON.parse(readFileSync(`${prevDir}/top1000-resolved.json`, 'utf8'));
  const prevDev = JSON.parse(readFileSync(`${prevDir}/dev-resolved.json`, 'utf8'));
  const prevSum = JSON.parse(readFileSync(`data/p3/judge-summary-round${ROUND - 1}.json`, 'utf8'));
  const badRank = new Set(prevSum.top.bad.map((r) => r.rank));
  const badSent = new Set(prevSum.dev.bad.map((x) => x.id));
  const sig = (ws) => JSON.stringify(ws.map((d) => [d.text, d.family, d.sense, d.note, d.chain, d.part, d.base]));
  topSel = top.filter((t, i) => badRank.has(t.rank) || sig(t.resolved) !== sig(prevTop[i].resolved));
  devSel = dev.filter((x, i) => badSent.has(x.id) || sig(x.words) !== sig(prevDev[i].words));
  console.log(`round ${ROUND}: ${topSel.length} top-1,000 words and ${devSel.length} sentences to judge again`);
}
mkdirSync(OUT, { recursive: true });

// the base a regular inflection is looked up as (walked -> walk, stopped -> stop, cities -> city, lights -> light):
// round 2 judges could not check these words without the base entry
const stems = (w) => {
  const x = w.toLowerCase(), r = [];
  for (const [re, to] of [[/ies$/, 'y'], [/ied$/, 'y'], [/(es|s)$/, ''], [/s$/, ''], [/(ed|d)$/, ''], [/ed$/, ''], [/ing$/, ''], [/ing$/, 'e'], [/([bdgmnprt])\1(ed|ing)$/, '$1'], [/ly$/, ''], [/ers?$/, ''], [/ists?$/, '']]) if (re.test(x)) r.push(x.replace(re, to));
  return r.filter((y) => y.length > 1);
};
// every spelling whose entries a judge needs
const need = new Set();
const addWord = (d) => {
  for (const s of [d.text, d.norm, d.base, d.part?.split(' of ')[1], ...stems(d.norm || d.text)]) if (s) { need.add(s.toLowerCase()); need.add(s[0].toUpperCase() + s.slice(1).toLowerCase()); }
};
for (const t of topSel) { need.add(t.word); need.add(t.word[0].toUpperCase() + t.word.slice(1)); t.resolved.forEach(addWord); }
for (const s of devSel) s.words.forEach(addWord);
// the English words a chain is built on (wooden < wood) have their entries shown too
const enSteps = (d) => (d.steps || []).map((x) => x.match(/^English (\S+)/)?.[1]).filter(Boolean);
for (const d of [...topSel.flatMap((t) => t.resolved), ...devSel.flatMap((x) => x.words)]) for (const e of enSteps(d)) { need.add(e.toLowerCase()); need.add(e[0].toUpperCase() + e.slice(1).toLowerCase()); }

const entries = new Map(); // spelling -> Map(etymology number -> {pos:Set, glosses:[], text})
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
  for (const s of (o.s || []).slice(0, 2)) { const g = `(${o.p}) ${(s.g || '').slice(0, 110)}`; if (s.g && e.glosses.length < 4 && !e.glosses.includes(g)) e.glosses.push(g); }
}

const clean = (x) => x.replace(/^Etymology tree\n[\s\S]*?\n(?=\S[^\n]{60,})/, '').replace(/\n+/g, ' / ').slice(0, 1100);
function entryBlock(sp) {
  const m = entries.get(sp);
  if (!m) return null;
  const lines = [`ENTRY "${sp}" (${m.size} etymolog${m.size === 1 ? 'y' : 'ies'}):`];
  let k = 0;
  for (const [n, e] of m) {
    if (++k > 7) { lines.push(`  …${m.size - 7} more etymologies left out`); break; }
    lines.push(`  Etymology ${n} [${[...e.pos].join(', ')}] meanings: ${e.glosses.join(' | ') || '(none)'}`);
    lines.push(`    text: ${clean(e.text) || '(no etymology text)'}`);
  }
  return lines.join('\n');
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const spellingsOf = (word, resolved) => {
  const s = new Set([word.toLowerCase()]);
  for (const d of resolved) for (const x of [d.norm, d.base, d.part?.split(' of ')[1], ...enSteps(d), ...stems(d.norm || d.text)]) if (x) s.add(x.toLowerCase());
  for (const x of [...s]) s.add(cap(x));
  return [...s];
};
function shown(d) {
  const head = [`family "${d.family}"`];
  if (d.part) head.push(`compound part ${d.part} (counts ${d.weight.toFixed(2)} in the shares)`);
  if (d.base && d.base.toLowerCase() !== (d.norm || d.text).toLowerCase()) head.push(`looked up as "${d.base}"`);
  if (d.sense) head.push(`meaning shown: "${d.sense}"`);
  if (d.otherSenses?.length) head.push(`other meanings offered in the card: ${d.otherSenses.map((s) => `"${s}"`).join(', ')}`);
  const body = d.note ? `NOTE (${d.status}): "${d.note}"` : d.steps?.length ? 'Modern English\n      ← ' + d.steps.join('\n      ← ') : `status ${d.status}, nothing drawn`;
  return `  [${d.text}] ${head.join('; ')}\n      ${body}`;
}

// top 1,000: 50 words a batch
const SIZE = 50;
let nt = 0;
for (let i = 0; i < topSel.length; i += SIZE) {
  const blocks = topSel.slice(i, i + SIZE).map((t) => {
    const lines = [`### ${t.rank}. ${t.word}`, 'SHOWN:', ...t.resolved.map(shown)];
    for (const sp of spellingsOf(t.word, t.resolved)) { const b = entryBlock(sp); if (b) lines.push(b); }
    return lines.join('\n');
  });
  writeFileSync(`${OUT}/${PRE}t-${String(++nt).padStart(2, '0')}.md`, blocks.join('\n\n') + '\n');
}
// development sentences: 11 a batch, entries once per batch in an appendix
let ns = 0;
for (let i = 0; i < devSel.length; i += 11) {
  const part = devSel.slice(i, i + 11);
  const sps = new Set();
  const blocks = part.map((s) => {
    for (const d of s.words) spellingsOf(d.norm || d.text, [d]).forEach((x) => sps.add(x));
    return [`### ${s.id}: ${s.text}`, ...s.words.map(shown)].join('\n');
  });
  const app = [...sps].sort().map(entryBlock).filter(Boolean);
  writeFileSync(`${OUT}/${PRE}s-${String(++ns).padStart(2, '0')}.md`, blocks.join('\n\n') + '\n\n## APPENDIX: dictionary entries\n\n' + app.join('\n\n') + '\n');
}
console.log(`judge batches: ${nt} top-1,000 (${SIZE} words each), ${ns} sentence batches; entries found for ${entries.size} spellings -> ${OUT}`);
