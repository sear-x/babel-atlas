// Phase 3 (P3.2 items 1, 2, 8): merges the Sonnet judges' decisions (data/raw/p3/decisions/*.jsonl) into the
// two decision files the build reads: data/senses.json (multi-origin spellings) and data/inflections.json
// (inflected forms). Hand corrections live in data/senses-hand.json and always win; each has a reason.
// Keys are normalised: "word:x…garbled" -> "word:x"; {"via":"bear:n1"} -> {"g":"bear:n1"}.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';

const dir = 'data/raw/p3/decisions';
const out = { m: {}, i: {} };
const problems = [];
for (const f of readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort()) {
  const kind = f[0];
  for (const line of readFileSync(`${dir}/${f}`, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let d;
    try { d = JSON.parse(line); } catch { problems.push(`${f}: bad line ${line.slice(0, 80)}`); continue; }
    const senses = (d.senses || []).map((s) => {
      const o = { pos: s.pos, label: s.label };
      if (s.via && String(s.via).includes(':')) o.g = String(s.via);
      else if (s.via) o.via = String(s.via).toLowerCase();
      else if (s.g) o.g = String(s.g);
      if (o.g) {
        const [sp, key] = o.g.split(':');
        o.g = `${sp}:${/^x/.test(key || '') ? 'x' : key}`;
      }
      return o;
    }).filter((s) => s.g || s.via);
    const rec = { senses, why: d.why || '' };
    if (d.name) rec.name = true;
    if (d.abbr) rec.abbr = String(d.abbr);
    out[kind][d.w] = rec;
  }
}
const hand = existsSync('data/senses-hand.json') ? JSON.parse(readFileSync('data/senses-hand.json', 'utf8')) : {};
for (const [w, rec] of Object.entries(hand)) {
  if (w.startsWith('_')) continue;
  const k = out.i[w] ? 'i' : 'm';
  out[k][w] = { ...rec, why: 'hand: ' + rec.why };
}
// Phase 3 review round 1 (A3, A6): the everyday order and neutral labels of multi-meaning words, reviewed by a
// Sonnet helper against frequency in running text (data/p3/review1/senses-order.jsonl, each with a reason)
const ORDER_FILE = 'data/p3/review1/senses-order.jsonl';
if (existsSync(ORDER_FILE)) for (const line of readFileSync(ORDER_FILE, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  const d = JSON.parse(line);
  // (Milestone 1: a hand decision marked "order":"hand" keeps its own order: march, the walking word first)
  if (hand[d.w]?.order === 'hand') continue;
  const k = out.i[d.w] ? 'i' : 'm';
  const rec = out[k][d.w];
  if (!rec || !rec.senses) { problems.push(`order: ${d.w} has no decision`); continue; }
  let ss = rec.senses.map((s, i) => (d.labels && d.labels[String(i)] ? { ...s, label: d.labels[String(i)] } : s));
  if (d.order) { if (d.order.length !== ss.length) { problems.push(`order: ${d.w} order length`); continue; } ss = d.order.map((i) => ss[i]); }
  out[k][d.w] = { ...rec, senses: ss, why: rec.why + '; order/labels: ' + d.why };
}
const about = (what) => `Phase 3 (PLAN.md P3.2 ${what}). word -> {senses:[{g:"spelling:etymology-key"|via:"base", pos, label}], why}; the first sense is the everyday one, the others are offered in the word card. name:true = a personal name (no journey); abbr = an abbreviation (no journey, its expansion shown). Decided by Sonnet judges against each entry's etymologies and meanings (scripts/p3/JUDGE-SENSES.md); "hand:" reasons are corrections made by the build session (data/senses-hand.json).`;
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync('data/senses.json', JSON.stringify({ _about: about('items 1 and 8: multi-origin spellings in the top 10,000'), ...sortObj(out.m) }, null, 0).replace(/\},"/g, '},\n"') + '\n');
writeFileSync('data/inflections.json', JSON.stringify({ _about: about('items 2 and 3: inflected forms in the top 10,000'), ...sortObj(out.i) }, null, 0).replace(/\},"/g, '},\n"') + '\n');
console.log(`senses.json ${Object.keys(out.m).length}, inflections.json ${Object.keys(out.i).length}, hand ${Object.keys(hand).filter((k) => !k.startsWith('_')).length}; problems ${problems.length}`);
for (const p of problems) console.log('  ' + p);
