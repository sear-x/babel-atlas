// Builds (and caches) a compact in-memory index of the etymology-db CSV.
// The CSV is untrusted downloaded data: it is only parsed as text, never executed.
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { serialize, deserialize } from 'node:v8';

export const CHAIN_REL = {
  inherited_from: 'inh',
  borrowed_from: 'bor',
  learned_borrowing_from: 'bor',
  semi_learned_borrowing_from: 'bor',
  unadapted_borrowing_from: 'bor',
  orthographic_borrowing_from: 'bor',
  calque_of: 'bor',
  semantic_loan_of: 'bor',
  'phono-semantic_matching_of': 'bor',
  derived_from: 'der',
};
// derivational relations, kept for English entries only
export const DERIV_REL = {
  has_suffix: 'suf',
  has_prefix: 'pre',
  has_affix: 'aff',
  has_confix: 'aff',
  compound_of: 'cmp',
  has_prefix_with_root: 'pwr',
  blend_of: 'bln',
  clipping_of: 'clp',
  'back-formation_from': 'bkf',
  abbreviation_of: 'clp',
  initialism_of: 'clp',
  has_root: 'rt',
  is_onomatopoeic: 'ono',
  etymologically_related_to: 'rel',
};

function parseLine(line, out) {
  // RFC-4180-ish; returns null if a quoted field is still open (needs next line)
  out.length = 0;
  let i = 0;
  const n = line.length;
  while (i <= n) {
    if (line[i] === '"') {
      let v = '';
      i++;
      for (;;) {
        if (i >= n) return null;
        const c = line[i];
        if (c === '"') {
          if (line[i + 1] === '"') { v += '"'; i += 2; continue; }
          i++;
          break;
        }
        v += c;
        i++;
      }
      out.push(v);
      if (line[i] === ',') i++;
      else i = n + 1;
    } else {
      const j = line.indexOf(',', i);
      if (j === -1) { out.push(line.slice(i)); break; }
      out.push(line.slice(i, j));
      i = j + 1;
      if (i === n) { out.push(''); break; }
    }
  }
  return out;
}

export async function loadIndex(csvPath, cachePath) {
  if (cachePath && existsSync(cachePath)) {
    const t = Date.now();
    const idx = deserialize(readFileSync(cachePath));
    console.log(`index: loaded cache (${idx.entries.size} entries) in ${((Date.now() - t) / 1000).toFixed(1)}s`);
    return idx;
  }
  const t = Date.now();
  // id -> { l, t, e: [[rel, relId, relLang, relTerm, parentPos, affixGroup]] }
  // affixGroup is set when the edge is one part of a "prefix + root" / "root + suffix" breakdown
  // (Wiktionary {{af}}/{{prefix}} inside an etymology chain); it names that group so the chain
  // builder can follow the root part only, never the prefix (award: ex + wardare -> wardare).
  const entries = new Map();
  let curId = '';
  let affixTags = new Set();
  const rl = createInterface({ input: createReadStream(csvPath).pipe(createGunzip()), crlfDelay: Infinity });
  const fields = [];
  let pending = '';
  let rows = 0;
  let kept = 0;
  let header = true;
  for await (const raw of rl) {
    const line = pending ? pending + '\n' + raw : raw;
    if (!parseLine(line, fields)) { pending = line; continue; }
    pending = '';
    if (header) { header = false; continue; }
    rows++;
    const [id, lang, term, reltype, relId, relLang, relTerm] = fields;
    if (id !== curId) { curId = id; affixTags = new Set(); }
    if (reltype === 'group_affix_root' && fields[8]) affixTags.add(fields[8]);
    let code = CHAIN_REL[reltype];
    if (!code) {
      if (lang !== 'English') continue;
      code = DERIV_REL[reltype];
      if (!code) continue;
    }
    if (code !== 'ono' && !relTerm) continue;
    let ent = entries.get(id);
    if (!ent) { ent = { l: lang, t: term, e: [] }; entries.set(id, ent); }
    const edge = [code, relId || '', relLang || '', relTerm || '', fields[10] === '' ? -1 : Number(fields[10])];
    if (fields[9] && affixTags.has(fields[9])) edge.push(fields[9]);
    ent.e.push(edge);
    kept++;
  }
  console.log(`index: parsed ${rows} rows, kept ${kept} edges on ${entries.size} entries in ${((Date.now() - t) / 1000).toFixed(1)}s`);
  const idx = { entries };
  if (cachePath) writeFileSync(cachePath, serialize(idx));
  return idx;
}

/** Wiktionary page titles drop macrons/breves for many languages. */
export function pageKey(lang, term) {
  const t = term.normalize('NFD').replace(/[̱̄̆]/g, '').normalize('NFC').replace(/^\*/, '');
  return lang + '\t' + t;
}

export function buildKeyMap(entries) {
  const byKey = new Map();
  for (const [id, ent] of entries) {
    const k = pageKey(ent.l, ent.t);
    if (!byKey.has(k)) byKey.set(k, id);
  }
  return byKey;
}
