// Phase 3, build session 3: the LEAN judging round the planner approved.
//   node scripts/p3/lean-judge.mjs select     -> data/p3/judge/v2/items.json + batches L-t-NN.md (top words, two
//                                               judges) and L-s-NN.md (words in sentences, one judge)
//   node scripts/p3/lean-judge.mjs summary    -> data/p3/judge/v2/summary.md/.json from the verdict files
//                                               v2/LA-t-NN.jsonl, v2/LB-t-NN.jsonl, v2/LD-s-NN.jsonl
// Only what can have changed is judged again. A word keeps its earlier verdict when what the visitor sees for it
// (family, meaning, note, chain, compound part, base) is exactly what it was when that verdict was given:
//   top 1,000: the strict v1 verdicts of both judges (data/p3/judge/v1-[AB]-t-*, carried words in
//              v1-carried-top.json), against the v1 display (data/p3/judge/v1-snap/top1000-resolved.json);
//   sentences: the v1 strict verdicts (v1-D-s-* for set 1, v1d2-D-s-* for set 2) against the v1 display; for set-1
//              sentences the strict round did not reach, the last verdict of rounds 1-4 against the round-4
//              display; and, for a word with a single meaning, a both-judges-right top-1,000 verdict for the very
//              same display.
// Everything else, and every earlier verdict that was not right, is judged again. Inputs are the current displays
// in data/p3/judge/v2/{top,dev1,dev2}.json (scripts/p3/resolve-sentences.p3.ts). Batches carry only the etymology
// text (about 1,500 characters a word), 35 items a batch. Never a held-out set.
import { readFileSync, writeFileSync, readdirSync, existsSync, createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const J = 'data/p3/judge', V2 = `${J}/v2`;
const OK = new Set(['RIGHT', 'UNCERTAIN-OK', 'NOTE-OK', 'INCOMPLETE-ENDS', 'NOT-A-WORD-ISSUE']);
const rd = (f) => JSON.parse(readFileSync(f, 'utf8'));
const jl = (f) => readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => l.trim()).map((l) => { try { return JSON.parse(l.trim().replace(/,$/, '')); } catch { return null; } }).filter(Boolean);
const files = (dir, re) => readdirSync(dir).filter((f) => re.test(f)).sort().map((f) => `${dir}/${f}`);
const sig = (d) => JSON.stringify([d.text, d.family, d.sense, d.note, d.chain, d.part, d.base]);
const top = rd(`${V2}/top.json`), dev1 = rd(`${V2}/dev1.json`), dev2 = rd(`${V2}/dev2.json`);

// ---- earlier verdicts
const topOld = rd(`${J}/v1-snap/top1000-resolved.json`);
const vA = new Map(), vB = new Map();
for (const f of files(J, /^v1-A-t-\d+\.jsonl$/)) for (const x of jl(f)) vA.set(+x.rank, x);
for (const f of files(J, /^v1-B-t-\d+\.jsonl$/)) for (const x of jl(f)) vB.set(+x.rank, x);
for (const x of rd(`${J}/v1-carried-top.json`)) { if (!vA.has(x.rank)) vA.set(x.rank, { verdict: x.A }); if (!vB.has(x.rank)) vB.set(x.rank, { verdict: x.B }); }
// sentence verdicts: id -> list in word order
const byId = (list) => { const m = new Map(); for (const x of list) { if (!m.has(x.id)) m.set(x.id, []); m.get(x.id).push(x); } return m; };
const d1v1 = byId(files(J, /^v1-D-s-\d+\.jsonl$/).flatMap(jl)), d2v1 = byId(files(J, /^v1d2-D-s-\d+\.jsonl$/).flatMap(jl));
// rounds 1-4 for set 1: the latest round that judged a sentence wins
const d1old = new Map();
for (const p of [/^D-s-\d+\.jsonl$/, /^r2-D-s-\d+\.jsonl$/, /^r3-D-s-\d+\.jsonl$/, /^r4-D-s-\d+\.jsonl$/]) for (const [id, l] of byId(files(J, p).flatMap(jl))) d1old.set(id, l);
const snapD1 = new Map(rd(`${J}/v1-snap/dev-resolved.json`).map((s) => [s.id, s]));
const snapD2 = new Map(rd(`${J}/v1-snap/dev2-resolved.json`).map((s) => [s.id, s]));
const snapR4 = new Map(rd(`${J}/round4/dev-resolved.json`).map((s) => [s.id, s]));
// a verdict list matched to a sentence's words by text, in order
const match = (words, list) => { const used = new Set(); return words.map((w) => { const i = (list || []).findIndex((x, k) => !used.has(k) && String(x.word).toLowerCase() === String(w.text).toLowerCase()); if (i < 0) return null; used.add(i); return list[i]; }); };
// top words right by both judges, by display (single-meaning words only are reused in sentences)
const topRight = new Map();

// ---- selection
const items = []; const keyOf = new Map();
const need = (kind, d, ctx) => {
  const k = kind + '|' + sig(d) + (kind === 's' && (d.otherSenses?.length || d.sense) ? '|' + ctx.text : '');
  if (!keyOf.has(k)) { const id = `${kind}${String(items.length + 1).padStart(4, '0')}`; keyOf.set(k, id); items.push({ id, kind, d, ctx }); }
  return keyOf.get(k);
};
const topOldBy = new Map(topOld.map((t) => [t.rank, t]));
const topState = top.map((t) => {
  const same = JSON.stringify(t.resolved.map(sig)) === JSON.stringify((topOldBy.get(t.rank)?.resolved || []).map(sig));
  const a = vA.get(t.rank), b = vB.get(t.rank);
  const ok = same && OK.has(a?.verdict) && OK.has(b?.verdict);
  if (ok) for (const d of t.resolved) if (!d.otherSenses?.length) topRight.set(sig(d), { A: a.verdict, B: b.verdict });
  return { rank: t.rank, word: t.word, kept: ok ? { A: a.verdict, B: b.verdict } : null, why: ok ? '' : !same ? 'changed' : 'not right before', item: ok ? null : need('t', { ...t.resolved[0], _all: t.resolved }, { rank: t.rank, word: t.word }) };
});
const topNow = new Map();
for (const t of topState) if (t.item) { const r = top.find((x) => x.rank === t.rank).resolved; if (r.length === 1 && !r[0].otherSenses?.length && !r[0].sense) topNow.set(sig(r[0]), t.item); }
const sentState = (set, list, v1, snap) => list.map((s) => {
  const old = snap.get(s.id);
  const vv = v1.get(s.id) ? match(old?.words || [], v1.get(s.id)) : null;
  const r4 = set === 'dev1' && !v1.get(s.id) && d1old.get(s.id) ? match(snapR4.get(s.id)?.words || [], d1old.get(s.id)) : null;
  const oldWords = vv ? old.words : r4 ? snapR4.get(s.id).words : [];
  const ver = vv || r4 || [];
  return { id: s.id, text: s.text, set, words: s.words.map((w, i) => {
    const j = oldWords.findIndex((o, k) => sig(o) === sig(w) && ver[k] && OK.has(ver[k].verdict) && Math.abs(k - i) <= 3);
    if (j >= 0) return { text: w.text, kept: ver[j].verdict };
    if (!w.otherSenses?.length && !w.sense && topRight.has(sig(w))) return { text: w.text, kept: 'top:' + topRight.get(sig(w)).A };
    // (a single-meaning word shown exactly as a top word judged in this round takes that word's verdicts)
    if (!w.otherSenses?.length && !w.sense && topNow.has(sig(w))) return { text: w.text, viaTop: topNow.get(sig(w)) };
    if (w.status === 'skip' || (!w.chain && !w.note && /^[^\p{L}]*$/u.test(w.text))) return { text: w.text, kept: 'NOT-A-WORD-ISSUE' };
    return { text: w.text, item: need('s', w, { id: s.id, text: s.text }) };
  }) };
});
const sents = [...sentState('dev1', dev1, d1v1, snapD1), ...sentState('dev2', dev2, d2v1, snapD2)];

// ---- etymology text, ~1,500 characters a word
async function entries(spellings) {
  const want = new Set(spellings), out = new Map();
  const rl = createInterface({ input: createReadStream('data/raw/kaikki/slim.jsonl') });
  for await (const l of rl) {
    if (!l.startsWith('{"w":"')) continue;
    const w = l.slice(6, l.indexOf('"', 6));
    if (!want.has(w)) continue;
    const o = JSON.parse(l);
    if (!out.has(w)) out.set(w, new Map());
    const m = out.get(w), key = o.n ?? '-';
    if (!m.has(key)) m.set(key, { pos: new Set(), g: (o.s || [])[0]?.g || '', text: o.x || '' });
    m.get(key).pos.add(o.p);
  }
  return out;
}
const clean = (x) => x.replace(/^Etymology tree\n[\s\S]*?\n(?=\S[^\n]{60,})/, '').replace(/\n+/g, ' / ');
const spellingsOf = (d) => { const s = new Set(); for (const x of [d.norm || d.text, d.base, d.part?.split(' of ')[1], ...(d.steps || []).map((y) => y.match(/^English (\S+)/)?.[1])]) if (x) s.add(String(x).toLowerCase()); return [...s]; };
function shown(d) {
  const head = [`family "${d.family}"`];
  if (d.part) head.push(`compound part ${d.part}`);
  if (d.base && d.base.toLowerCase() !== (d.norm || d.text).toLowerCase()) head.push(`looked up as "${d.base}"`);
  if (d.sense) head.push(`meaning shown: "${d.sense}"`);
  if (d.otherSenses?.length) head.push(`other meanings in the card: ${d.otherSenses.map((s) => `"${s}"`).join(', ')}`);
  const body = d.note ? `NOTE: "${d.note}"` : d.steps?.length ? 'Modern English ← ' + d.steps.join(' ← ') : `nothing drawn (${d.status})`;
  return `[${d.text}] ${head.join('; ')}\n  ${body}`;
}

const mode = process.argv[2];
if (mode === 'select') {
  const all = new Set(items.flatMap((it) => (it.d._all || [it.d]).flatMap(spellingsOf)));
  for (const x of [...all]) all.add(x[0].toUpperCase() + x.slice(1));
  const E = await entries(all);
  const textFor = (d) => {
    let budget = +(process.env.ETYM || 1500); const out = [];
    for (const sp of spellingsOf(d).flatMap((x) => [x, x[0].toUpperCase() + x.slice(1)])) {
      const m = E.get(sp); if (!m || budget <= 0) continue;
      const capital = sp[0] !== sp[0].toLowerCase();
      for (const [n, e] of m) {
        if (budget <= 0) break;
        // (a capitalised spelling is mostly a name: its start is enough)
        const t = clean(e.text || '(no etymology text)').slice(0, capital ? 250 : Math.max(200, Math.min(budget, 900)));
        out.push(`  ENTRY "${sp}" etym ${n} [${[...e.pos].join(', ')}] "${e.g.slice(0, 70)}": ${t}`);
        budget -= t.length + 60;
      }
    }
    return out.join('\n') || '  (no entry found)';
  };
  const block = (it) => {
    const ds = it.d._all || [it.d];
    const head = it.kind === 't' ? `### ${it.id}. ${it.ctx.word} (top word ${it.ctx.rank}, judged ALONE: everyday meaning)` : `### ${it.id}. ${it.d.text} — in the sentence: "${it.ctx.text}"`;
    return [head, ...ds.map(shown), ...ds.slice(0, 2).map(textFor)].join('\n');
  };
  // (planner's choice for this round: SETS=dev2 judges only that set's sentence words; the others keep their
  // earlier verdicts and are reported as such. TOP_SIZE / S_SIZE: items a file, one file a helper)
  const sets = (process.env.SETS || 'dev1,dev2').split(',');
  const inSets = (x) => x.kind !== 's' || sets.includes(/^d/.test(x.ctx.id) ? 'dev2' : 'dev1');
  const write = (kind, pre, size) => {
    const list = items.filter((x) => x.kind === kind && inSets(x)); let n = 0;
    for (let i = 0; i < list.length; i += size) writeFileSync(`${V2}/${pre}-${String(++n).padStart(2, '0')}.md`, list.slice(i, i + size).map(block).join('\n\n') + '\n');
    return n;
  };
  const nt = write('t', 'L-t', +(process.env.TOP_SIZE || 35)), ns = write('s', 'L-s', +(process.env.S_SIZE || 35));
  writeFileSync(`${V2}/items.json`, JSON.stringify({ items: items.map((x) => ({ id: x.id, kind: x.kind, word: x.ctx.word || x.d.text, ctx: x.ctx })), topState, sents }, null, 0));
  const tN = items.filter((x) => x.kind === 't').length, sN = items.length - tN;
  console.log(`top 1,000: ${topState.filter((x) => x.kept).length} keep their verdicts, ${tN} to judge (changed ${topState.filter((x) => x.why === 'changed').length}, not right before ${topState.filter((x) => x.why === 'not right before').length}) -> ${nt} batches x 2 judges`);
  console.log(`sentences: ${sN} word displays to judge -> ${ns} batches x 1 judge; sentences with nothing to judge: ${sents.filter((s) => s.words.every((w) => w.kept)).length} of ${sents.length}`);
} else if (mode === 'summary') {
  const S = rd(`${V2}/items.json`);
  const load = (re) => { const m = new Map(); for (const f of files(V2, re)) for (const x of jl(f)) m.set(x.id, x); return m; };
  const A = load(/^LA-t-\d+\.jsonl$/), B = load(/^LB-t-\d+\.jsonl$/), D = load(/^LD-s-\d+\.jsonl$/);
  // a later round's verdict files (LA2-, LB2-, LD2-) replace the first round's for the items they judge
  for (const [m, re] of [[A, /^LA2-t-\d+\.jsonl$/], [B, /^LB2-t-\d+\.jsonl$/], [D, /^LD2-s-\d+\.jsonl$/]]) for (const [k, v] of load(re)) m.set(k, v);
  const topRows = S.topState.map((t) => t.kept ? { ...t, A: t.kept.A, B: t.kept.B } : { ...t, A: A.get(t.item)?.verdict, B: B.get(t.item)?.verdict, pA: A.get(t.item)?.problem, pB: B.get(t.item)?.problem });
  const topBad = topRows.filter((r) => !OK.has(r.A) || !OK.has(r.B));
  // (a word that takes a top word's verdicts counts as right only when both judges say so)
  const viaTop = (id) => { const a = A.get(id), b = B.get(id); return OK.has(a?.verdict) && OK.has(b?.verdict) ? { v: a.verdict } : { v: [a?.verdict, b?.verdict].find((x) => !OK.has(x)) ?? undefined, p: (!OK.has(a?.verdict) ? a?.problem : b?.problem) }; };
  const sRows = S.sents.map((s) => ({ ...s, words: s.words.map((w) => w.kept ? { ...w, v: w.kept.replace(/^top:/, '') } : w.viaTop ? { ...w, ...viaTop(w.viaTop) } : { ...w, v: D.get(w.item)?.verdict, p: D.get(w.item)?.problem }) }));
  for (const s of sRows) for (const w of s.words) if (w.v === undefined && w.item && !D.has(w.item)) w.v = 'NOT-JUDGED';
  const fully = (set) => sRows.filter((s) => s.set === set && s.words.every((w) => OK.has(w.v))).length;
  const tot = (set) => sRows.filter((s) => s.set === set).length;
  const open = (set) => sRows.filter((s) => s.set === set && s.words.some((w) => w.v === 'NOT-JUDGED')).length;
  const wrongS = (set) => sRows.filter((s) => s.set === set && s.words.some((w) => !OK.has(w.v) && w.v !== 'NOT-JUDGED')).length;
  const md = [`# Lean judging summary (Phase 3 build 3)`, '',
    `- Top 1,000: ${1000 - topBad.length} right by both judges (${topRows.filter((r) => r.kept).length} kept from v1, ${topRows.filter((r) => !r.kept).length} judged now)`,
    `- Development set 1: ${fully('dev1')} of ${tot('dev1')} sentences fully right by earlier verdicts; ${wrongS('dev1')} with a word judged wrong; ${open('dev1')} with a changed word not re-judged this round (planner's choice)`,
    `- Development set 2: ${fully('dev2')} of ${tot('dev2')} sentences fully right; ${wrongS('dev2')} with a word judged wrong; ${open('dev2')} with a word not judged`, '', '## Top 1,000: not right by both', '',
    ...topBad.map((r) => `- ${r.rank} ${r.word}: A ${r.A ?? 'none'}${r.pA ? ` (${r.pA})` : ''}; B ${r.B ?? 'none'}${r.pB ? ` (${r.pB})` : ''}`), '', '## Sentences: words not right', '',
    ...sRows.flatMap((s) => s.words.filter((w) => !OK.has(w.v) && w.v !== 'NOT-JUDGED').map((w) => `- ${s.set} ${s.id} "${w.text}": ${w.v ?? 'none'}${w.p ? ` (${w.p})` : ''}`))];
  writeFileSync(`${V2}/summary.md`, md.join('\n') + '\n');
  writeFileSync(`${V2}/summary.json`, JSON.stringify({ top: 1000 - topBad.length, dev1: fully('dev1'), dev2: fully('dev2'), topBad, sentBad: sRows.flatMap((s) => s.words.filter((w) => !OK.has(w.v)).map((w) => ({ set: s.set, id: s.id, ...w }))) }, null, 1));
  console.log(md.slice(0, 5).join('\n'));
} else console.log('usage: node scripts/p3/lean-judge.mjs select|summary');
