// Phase 3 (P3.4 gate part 1): tallies the judges' verdicts.
//   node scripts/p3/judge-summary.mjs [prefix]      (default prefix "", i.e. data/p3/judge/A-t-*, B-t-*, D-s-*)
// Top 1,000: a word counts as right only when BOTH judges give RIGHT, UNCERTAIN-OK, NOTE-OK or INCOMPLETE-ENDS
// (INCOMPLETE-ENDS is allowed by the gate and listed). Development sentences: a sentence is right when every
// judged word in it is right (NOT-A-WORD-ISSUE counts as right). Writes data/p3/judge-summary.md and .json.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';

const DIR = 'data/p3/judge';
const tag = process.argv[2] || '';
const OK = new Set(['RIGHT', 'UNCERTAIN-OK', 'NOTE-OK', 'INCOMPLETE-ENDS', 'NOT-A-WORD-ISSUE']);
const read = (f) => readFileSync(`${DIR}/${f}`, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l, i) => {
  try { return JSON.parse(l.trim().replace(/,$/, '')); } catch { console.warn(`bad line ${f}:${i + 1}`); return null; }
}).filter(Boolean);
const files = readdirSync(DIR);
const load0 = (p) => files.filter((f) => f.startsWith(p) && f.endsWith('.jsonl')).sort().flatMap(read);
// a later round (prefix rN-) judged only what changed or was flagged; everything else keeps its verdict from the
// round before (round 1 files have no prefix), so the tally covers all 1,000 words and all 220 sentences
const prevTag = (t) => { const n = +(t.match(/^r(\d+)-$/)?.[1] || 0); return n > 2 ? `r${n - 1}-` : n === 2 ? '' : null; };
function load(p) {
  const kind = p.slice(tag.length);
  let got = load0(p);
  for (let t = prevTag(tag); t !== null; t = prevTag(t)) {
    const older = load0(t + kind);
    const key = (x) => (kind.startsWith('D') ? x.id : String(x.rank));
    const have = new Set(got.map(key));
    got = [...got, ...older.filter((x) => !have.has(key(x)))];
  }
  return got;
}

const A = load(`${tag}A-t-`), B = load(`${tag}B-t-`);
const top = JSON.parse(readFileSync('data/p3/top1000-resolved.json', 'utf8'));
const byRank = (arr) => new Map(arr.map((x) => [Number(x.rank), x]));
const a = byRank(A), b = byRank(B);
const rows = top.map((t) => ({ rank: t.rank, word: t.word, A: a.get(t.rank), B: b.get(t.rank) }));
const missingA = rows.filter((r) => !r.A).length, missingB = rows.filter((r) => !r.B).length;
const bad = rows.filter((r) => !OK.has(r.A?.verdict) || !OK.has(r.B?.verdict));
const ends = rows.filter((r) => OK.has(r.A?.verdict) && OK.has(r.B?.verdict) && (r.A.verdict === 'INCOMPLETE-ENDS' || r.B.verdict === 'INCOMPLETE-ENDS'));
const agree = rows.filter((r) => r.A && r.B && OK.has(r.A.verdict) === OK.has(r.B.verdict)).length;
const count = (arr) => arr.reduce((m, x) => ((m[x?.verdict ?? 'none'] = (m[x?.verdict ?? 'none'] || 0) + 1), m), {});

// development sentences
const D = load(`${tag}D-s-`);
// (DEV_IN: another sentence set, e.g. the second development set of the planner's review round 1)
const DEV_IN = process.env.DEV_IN || 'data/p3/dev-resolved.json';
const dev = existsSync(DEV_IN) ? JSON.parse(readFileSync(DEV_IN, 'utf8')) : [];
const sent = new Map(dev.map((s) => [s.id, { id: s.id, text: s.text, bad: [], judged: 0 }]));
for (const v of D) {
  const s = sent.get(v.id);
  if (!s) continue;
  s.judged++;
  if (!OK.has(v.verdict)) s.bad.push(v);
}
const judgedSent = [...sent.values()].filter((s) => s.judged);
const sentOk = judgedSent.filter((s) => !s.bad.length).length;

const md = [
  `# Phase 3 judge summary${tag ? ` (${tag})` : ''}`,
  '',
  `## Top 1,000 (two independent Sonnet judges, A and B)`,
  `- right by both: ${1000 - bad.length} of 1000; not right by at least one: ${bad.length}; judges agree on right/not right: ${agree}`,
  `- missing verdicts: A ${missingA}, B ${missingB}`,
  `- verdicts A: ${JSON.stringify(count(rows.map((r) => r.A)))}`,
  `- verdicts B: ${JSON.stringify(count(rows.map((r) => r.B)))}`,
  '',
  '### Not right (A | B)',
  ...bad.map((r) => `- ${r.rank} **${r.word}**: A ${r.A?.verdict ?? '-'}${r.A?.problem ? ` (${r.A.problem})` : ''} | B ${r.B?.verdict ?? '-'}${r.B?.problem ? ` (${r.B.problem})` : ''}`),
  '',
  '### Allowed: the entry itself goes no further (INCOMPLETE-ENDS)',
  ends.map((r) => r.word).join(', '),
  '',
  `## Development sentences (one Sonnet judge, every word looked up in the entry)`,
  `- sentences judged: ${judgedSent.length} of ${dev.length}; fully right: ${sentOk} (${judgedSent.length ? ((100 * sentOk) / judgedSent.length).toFixed(1) : 0}%)`,
  `- word verdicts: ${JSON.stringify(count(D))}`,
  '',
  '### Sentences with a wrong word',
  ...judgedSent.filter((s) => s.bad.length).map((s) => `- ${s.id} "${s.text}": ${s.bad.map((v) => `**${v.word}** ${v.verdict}${v.problem ? ` (${v.problem})` : ''}`).join('; ')}`),
];
writeFileSync(`data/p3/judge-summary${tag ? '-' + tag : ''}.md`, md.join('\n') + '\n');
writeFileSync(`data/p3/judge-summary${tag ? '-' + tag : ''}.json`, JSON.stringify({ top: { right: 1000 - bad.length, bad: bad.map((r) => ({ rank: r.rank, word: r.word, A: r.A, B: r.B })), ends: ends.map((r) => r.word) }, dev: { judged: judgedSent.length, ok: sentOk, bad: judgedSent.filter((s) => s.bad.length) } }, null, 1));
console.log(md.slice(0, 7).join('\n'));
console.log(`dev: ${sentOk}/${judgedSent.length} sentences fully right`);
