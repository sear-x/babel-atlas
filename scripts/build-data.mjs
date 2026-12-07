// Phase 2 data build: kaikki.org English extract of Wiktionary (Wiktextract) + hand-curated tables
//   -> small browser files in public/data/.
// Inputs: data/raw/kaikki/kaikki.org-dictionary-English.jsonl.gz (untrusted, parsed as JSON only),
//         data/wordlist.txt, data/languages.json, data/overrides.json, data/irregulars.json,
//         data/gapfill.json (optional, from scripts/gapfill.mjs), data/flag-whitelist.json, tests/golden.json
// Outputs: public/data/langs.json, public/data/lemmas.json, public/data/words/<letter>.json,
//          data/build-report.json, data/chains-top10k.jsonl (for the audit), data/spot-check.md
//
// Rules (PLAN.md P2.3 item 1): each English entry's own ordered inh/bor/der templates (or its {{etymon}}
// outline), one etymology chosen per spelling, stop at the first top-level proto-language, calques kept
// as a marked "modelled on" step, jumps to a proto-language marked "ultimately", text rules for entries
// without templates, spelling variants into lemmas.json, and an explicit entry for every listed word.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { loadKaikki } from './lib/kaikki.mjs';
import { chainFromEntry, cleanTerm, splitTree, normCode, ANCESTOR_TEMPLATES } from './lib/chain.mjs';
import { validateChain, inheritOk, isDescendant } from './lib/validate-chain.mjs';
import { continueChains } from './p3/lib/continue.mjs';
// chains continued with steps copied from another word's chain: steps key -> index of the first copied step
// (those steps are text-checked where they come from, not against this word's entry)
const APPENDED = new Map();
const stepsKey = (ch) => ch.map((h) => h[0] + ':' + h[1]).join('|');
const chainsOfAny = (v) => (Array.isArray(v) ? [v] : v && typeof v === 'object' && Array.isArray(v.s) ? v.s.filter((s) => Array.isArray(s.e)).map((s) => s.e) : []);

const GZ = 'data/raw/kaikki/kaikki.org-dictionary-English.jsonl.gz';
if (!existsSync(GZ)) {
  console.error(`Missing ${GZ} — run \`npm run fetch-data\` first.`);
  process.exit(1);
}
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const strip = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => !k.startsWith('_')));
const LANGS = strip(readJson('data/languages.json'));
const OVERRIDES = strip(readJson('data/overrides.json'));
// Phase 3 round-1 fixes (data/fixes-p3.json, scripts/p3/apply-fixes.mjs): a reviewed chain or note from the judges'
// findings replaces the word's hand override; "keep" entries only record a rejected complaint
const FIXES_P3 = existsSync('data/fixes-p3.json') ? strip(readJson('data/fixes-p3.json')) : {};
// Round 2: hand fixes and overrides that a rule now does better are retired here, each with its reason
// (data/retired-fixes.json); the rule's result is then shown
{
  const RETIRED = existsSync('data/retired-fixes.json') ? strip(readJson('data/retired-fixes.json')) : {};
  for (const w of Object.keys(RETIRED)) { delete FIXES_P3[w]; delete OVERRIDES[w]; }
}
for (const [w, f] of Object.entries(FIXES_P3)) {
  if (f.chain) OVERRIDES[w] = f.chain;
  else if (f.note) OVERRIDES[w] = { note: f.note, kind: f.kind === 'abbr' ? 'abbr' : 'note' };
}
const IRREG = strip(readJson('data/irregulars.json'));
const GOLDEN = strip(readJson('tests/golden.json'));
const GAPFILL = existsSync('data/gapfill.json') ? strip(readJson('data/gapfill.json')) : {};
const WHITELIST = existsSync('data/flag-whitelist.json') ? strip(readJson('data/flag-whitelist.json')) : {};
// Phase 3 item 6: words whose chain trips a validity check but is right, each with a written reason
const WHITELIST_CHECKS = existsSync('data/check-whitelist.json') ? strip(readJson('data/check-whitelist.json')) : {};
const WORDS = readFileSync('data/wordlist.txt', 'utf8').trim().split(/\r?\n/);
const WORDSET = new Set(WORDS);
const RANK = new Map(WORDS.map((w, i) => [w, i]));

const ENTRIES = await loadKaikki(GZ, 'data/raw/kaikki/slim.jsonl');
console.log(`kaikki English entries: ${ENTRIES.length}`);

// ---------- language names -> codes (curated table first, then votes from template expansions) ----------
const nameVotes = new Map();
for (const e of ENTRIES) {
  for (const [name, args, exp] of e.T) {
    if (!ANCESTOR_TEMPLATES.has(name) && name !== 'cog' && name !== 'm' && name !== 'm+' && name !== 'cal') continue;
    const code = String((name === 'cog' || name === 'm' ? args['1'] : args['2']) || '');
    const shown = cleanTerm(name === 'cog' || name === 'm' ? args['3'] || args['2'] : args['4'] || args['3']);
    if (!code || !exp || !shown) continue;
    const i = exp.indexOf(shown);
    if (i <= 1) continue;
    const lname = exp.slice(0, i).trim().replace(/^(?:(?:unadapted|learned|semi-learned|orthographic|partial)\s+)?(?:borrowed|borrowing|inherited|derived|calque|semantic loan)\s+(?:from|of)\s+/i, '');
    if (!lname || lname.length > 40 || /[,(“]/.test(lname)) continue;
    const k = lname + '\u0000' + code;
    nameVotes.set(k, (nameVotes.get(k) || 0) + 1);
  }
}
const nameToCodeMap = new Map();
const best = new Map();
for (const [k, v] of nameVotes) {
  const [n, c] = k.split('\u0000');
  if (!best.has(n) || best.get(n)[1] < v) best.set(n, [c, v]);
}
for (const [n, [c]] of best) nameToCodeMap.set(n, c);
for (const [code, L] of Object.entries(LANGS)) {
  nameToCodeMap.set(L.name, code);
  for (const a of L.aliases || []) nameToCodeMap.set(a, code);
}
const codeName = new Map();
for (const [n, c] of nameToCodeMap) if (!codeName.has(c)) codeName.set(c, n);
for (const [code, L] of Object.entries(LANGS)) codeName.set(code, L.name);
const nameToCode = { byLength: [...nameToCodeMap].sort((a, b) => b[0].length - a[0].length) };

// ---------- entries by spelling ----------
const byWord = new Map();
for (const e of ENTRIES) {
  let a = byWord.get(e.w);
  if (!a) byWord.set(e.w, (a = []));
  a.push(e);
}

// Round 2 R2: the modern English word an Old or Middle English form became (wīf -> wife, mann -> man, būtan ->
// but), from the entries' own first "inherited from Old/Middle English X" step; the commonest word wins. Used to
// read Old English compounds (wīf + mann) as modern parts.
const foldOld = (s) => String(s).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/^\*/, '').replace(/[ȝ]/g, 'g');
const OLD_MODERN_ALL = new Map();
{
  const rank0 = new Map(WORDS.map((w, i) => [w, i]));
  for (const e of ENTRIES) {
    if (!/^[a-z]+$/.test(e.w) || e.p === 'name' || !rank0.has(e.w) || (e.n != null && +e.n > 1)) continue;
    for (const lang of ['ang', 'enm']) {
      const t = (e.T || []).find((x) => x[0] === 'inh' && x[1]['2'] === lang);
      if (!t || !t[1]['3']) continue;
      const k = lang + ':' + foldOld(t[1]['3']);
      const cur = OLD_MODERN_ALL.get(k);
      if (!cur || rank0.get(e.w) < rank0.get(cur)) OLD_MODERN_ALL.set(k, e.w);
    }
  }
}
const POS_MAIN = new Set(['noun', 'verb', 'adj', 'adv', 'pron', 'prep', 'conj', 'det', 'num', 'intj', 'particle', 'article', 'postp', 'contraction']);
const ABBR_TAGS = new Set(['abbreviation', 'initialism', 'acronym', 'clipping']);
const WEAK_TAGS = new Set(['obsolete', 'archaic', 'rare', 'misspelling', 'nonstandard', 'dialectal', 'eye-dialect', 'pronunciation-spelling']);
const isFormOf = (s) => !!s.f || s.t?.includes('form-of');
const isAltOf = (s) => !!s.a || s.t?.includes('alt-of') || /\b(spelling|form|case form) of\b/i.test(s.g);

/** Etymology groups for a spelling (one per etymology number), each with a score. */
let ONLY_POS = null; // set by resolveSpellingOwn: keep only etymologies that have an entry of this part of speech
let EXCLUDE_BASE = null;
let FILTER_WORD = null; // the filters above apply to this word only, never to words reached from it // set by resolveSpellingOwn: hide the etymology that is "past tense of <base>"
function groupsFor(spelling) {
  let es = byWord.get(spelling);
  if (es && EXCLUDE_BASE && spelling.toLowerCase() === FILTER_WORD) {
    const ex = EXCLUDE_BASE;
    const keyOf = (e) => (e.n != null ? 'n' + e.n : 'x' + (e.x || '').slice(0, 160));
    const bad = new Set(es.filter((e) => e.s.some((sn) => isFormOf(sn) && ((sn.f && sn.f[0]) || '').toLowerCase() === ex)).map(keyOf));
    const kept = es.filter((e) => !bad.has(keyOf(e)));
    if (kept.length) es = kept;
  }
  if (es && ONLY_POS && spelling.toLowerCase() === FILTER_WORD) {
    const keyOf = (e) => (e.n != null ? 'n' + e.n : 'x' + (e.x || '').slice(0, 160));
    const good = new Set(es.filter((e) => e.p === ONLY_POS && e.s.some((sn) => !isFormOf(sn))).map(keyOf));
    const kept = es.filter((e) => good.has(keyOf(e)));
    if (kept.length) es = kept;
  }
  if (!es) return [];
  const m = new Map();
  for (const e of es) {
    const key = e.n != null ? 'n' + e.n : 'x' + (e.x || '').slice(0, 160);
    let g = m.get(key);
    if (!g) m.set(key, (g = { key, n: e.n != null ? +e.n : 0, entries: [], spelling }));
    g.entries.push(e);
  }
  const groups = [...m.values()];
  for (const g of groups) {
    let score = 0, senses = 0, abbr = 0, alt = 0, form = 0, name = 0;
    for (const e of g.entries) {
      if (e.p === 'name') { name += e.k; continue; }
      if (POS_MAIN.has(e.p)) score += 1;
      for (const s of e.s) {
        senses++;
        if (s.t?.some((t) => ABBR_TAGS.has(t))) { abbr++; continue; }
        if (isFormOf(s)) { form++; continue; }
        if (isAltOf(s)) { alt++; score += 0.3; continue; }
        if (s.t?.some((t) => WEAK_TAGS.has(t))) { score += 0.25; continue; }
        score += 1;
      }
      if (e.k > 8) score += Math.min(e.k - 8, 20) * 0.5;
    }
    if (g.n <= 1) score += 1.5;
    g.score = score;
    g.onlyName = name > 0 && senses === 0;
    g.onlyAbbr = senses > 0 && abbr === senses;
    g.onlyAlt = senses > 0 && alt + form === senses && alt > 0;
    g.onlyForm = senses > 0 && form === senses;
    // Phase 3: a record with no etymology text and no gloss at all (the 'noun' twin of Africa, Asia) is empty too
    g.empty = (senses === 0 && name === 0) || (name === 0 && g.entries.every((e) => !(e.x || '').trim() && e.s.every((s) => !(s.g || '').trim())));
  }
  return groups;
}

function chooseGroup(groups) {
  const real = groups.filter((g) => !g.onlyName && !g.onlyAbbr && !g.onlyAlt && !g.onlyForm && !g.empty);
  const pool = real.length ? real : groups.filter((g) => !g.onlyName && !g.onlyAbbr && !g.onlyForm && !g.empty).length ? groups.filter((g) => !g.onlyName && !g.onlyAbbr && !g.onlyForm && !g.empty) : groups;
  const pointer = (g) => (g.entries.some((e) => /\bEtymology \d\b|\bthe above\b/.test(e.x || '') && (e.x || '').length < 300) ? 1 : 0);
  // ...but only in favour of a group that has a text of its own
  const hasText = (g) => g.entries.some((e) => (e.x || '').trim());
  const key = pool.some(pointer) ? (g) => (pointer(g) || !hasText(g) ? 1 : 0) : () => 0;
  return [...pool].sort((a, b) => key(a) - key(b) || b.score - a.score || a.n - b.n)[0];
}

/** The richest entry in a group (most ancestor templates, then longest text). */
function repEntry(g) {
  return [...g.entries].sort((a, b) => b.T.filter((t) => ANCESTOR_TEMPLATES.has(t[0])).length - a.T.filter((t) => ANCESTOR_TEMPLATES.has(t[0])).length || (b.x || '').length - (a.x || '').length)[0];
}

const proseOf = (e) => splitTree(e.x || '', e.w).prose.trim();
const firstSentence = (t) => {
  const flat = t.replace(/\s+/g, ' ').trim();
  const sents = flat.match(/[^.!?]+(?:[.!?]+(?=\s+[A-Z“"(]|$)|$)/g) || [flat];
  let s = sents[0].trim();
  // add the next sentence when the first does not say where the word came from
  if (sents[1] && !/\b(from|origin|of|coined|named|after)\b/i.test(s) && (s + ' ' + sents[1]).length < 240) s = (s + ' ' + sents[1].trim());
  if (s.length > 220) s = s.slice(0, 217).replace(/\s+\S*$/, '') + '…';
  return s;
};

// ---------- text rules ----------
const REF_RE = /^[^.]{0,60}?\b(?:spelling|form|case form|variant)\s+of\s+([\p{L}'’.-]+(?:\s[\p{L}'-]+)?)/iu;
const SHORT_RE = /\b(clipping|shortening|short form|diminutive|pet form|hypocoristic form|abbreviation|contraction|ellipsis|apheretic form|aphetic form|back-formation|shortened form)\s+(?:of|from)\s+([\p{L}'’-]+(?:\s[\p{L}'’-]+){0,3})/iu;
const SHORT_TPL = new Set(['clipping', 'clip', 'clipping of', 'short for', 'abbrev', 'abbreviation', 'abbreviation of', 'ellipsis', 'ellipsis of', 'contraction', 'contr', 'back-form', 'back-formation', 'backformation', 'bf', 'apheretic form', 'shortening']);
const AFFIX_TPL = new Set(['af', 'affix', 'suffix', 'suf', 'prefix', 'pre', 'confix', 'con', 'com', 'compound', 'blend', 'surf', 'surface analysis', 'univerbation']);
const UNK_TPL = new Set(['unk', 'unknown', 'unc', 'uncertain']);
const ONOM_TPL = new Set(['onomatopoeic', 'onom', 'imitative', 'sound-symbolic']);
const isAffixStr = (t) => /^-|-$/.test(t);

/** Returns { hops, kind, note } for one spelling, or null if no entry. depth limits redirects. */
const cache = new Map();
function resolveSpelling(word, depth = 0) {
  const key = word + '|' + depth;
  if (cache.has(key)) return cache.get(key);
  cache.set(key, null);
  // a word reached through another (tricky < trick) uses that word's hand-checked chain when it has one
  if (depth > 0 && OVERRIDES[word] !== undefined) {
    const o = OVERRIDES[word];
    const r = Array.isArray(o)
      ? { kind: 'direct', note: '', hops: o.map(([code, form, rel, gloss]) => ({ code, form, rel: String(rel).replace(/[~?]+$/, ''), gloss: gloss || '', ult: String(rel).includes('~'), uncertain: String(rel).includes('?') })) }
      : { kind: typeof o === 'string' ? o : o.kind, note: typeof o === 'string' ? '' : o.note, hops: [] };
    cache.set(key, r);
    return r;
  }
  const r = resolveSpellingInner(word, depth);
  cache.set(key, r);
  return r;
}

/** A word's own history, leaving out the etymology in which it is a form of its irregular base (bit, not bite). */
function resolveSpellingOwn(word, pos = null) {
  EXCLUDE_BASE = IRREG[word] || null;
  ONLY_POS = pos;
  FILTER_WORD = word;
  try { return resolveSpellingInner(word, 0); } finally { EXCLUDE_BASE = null; ONLY_POS = null; FILTER_WORD = null; }
}

function spellings(word) {
  const out = [word];
  const cap = word[0].toUpperCase() + word.slice(1);
  if (cap !== word) out.push(cap);
  if (word.toUpperCase() !== cap) out.push(word.toUpperCase());
  return out.filter((s) => byWord.has(s));
}

// lowercase words whose everyday sense lives under another spelling ("i" is the pronoun I, not the letter)
const FORCE_SPELLING = { i: 'I', canada: 'Canada' };
// Phase 3 (P3.2 item 1): a sense decision names the etymology to show ("can:n1"); set while resolving it
let FORCED = null;
function resolveSpellingInner(word, depth) {
  if (FORCED && depth === 0 && word === FORCED.word) {
    const groups = groupsFor(FORCED.sp);
    const g = groups.find((x) => x.key === FORCED.key);
    if (g) return resolveGroup(word, depth, FORCED.sp, groups, g);
  }
  const sp = FORCE_SPELLING[word] && byWord.has(FORCE_SPELLING[word]) ? [FORCE_SPELLING[word]] : spellings(word);
  if (!sp.length) return null;
  // lowercase first; the capitalised spelling (a name such as Steve, Dan, or English, Monday) wins when
  // the lowercase spelling has little of its own (score < 2.5) and the capitalised one has more
  const usefulScore = (gs) => Math.max(0, ...gs.filter((g) => !g.onlyName && !g.onlyAbbr && !g.empty).map((g) => g.score));
  const nameScore = (gs) => gs.filter((g) => g.onlyName).reduce((a, g) => a + g.entries.reduce((b, e) => b + e.k, 0), 0);
  let groups = [];
  let spelling = sp[0];
  let allowNames = false;
  const cands = sp.map((s) => ({ s, gs: groupsFor(s) }));
  const lower = cands.find((c) => c.s === word);
  const capC = cands.find((c) => c.s !== word && c.s === word[0].toUpperCase() + word.slice(1));
  // senses of the lowercase spelling that are ordinary (not obsolete/rare/slang/abbreviation/alternative forms)
  const plainSenses = (gs) => gs.filter((g) => !g.onlyName && !g.onlyAbbr && !g.empty && !g.onlyAlt && !g.onlyForm).flatMap((g) => g.entries.flatMap((e) => e.s)).filter((x) => !x.t?.some((t) => WEAK_TAGS.has(t) || ABBR_TAGS.has(t) || t === 'slang' || t === 'informal' || t === 'colloquial')).length;
  const capNames = capC ? nameScore(capC.gs) : 0;
  // the capitalised spelling wins only when it clearly outweighs the lowercase one: Canada over the unit
  // "canada", German over archaic "german", but never the surname Than over the conjunction "than"
  const lowPlain = lower ? plainSenses(lower.gs) : 0;
  const lowU = usefulScore(lower?.gs || []);
  const country = capC && capC.gs.some((g) => g.entries.some((e) => e.p === 'name' && e.s.some((sn) => /^(?:An?|The)\s+(?:[\w-]+\s+){0,3}?(?:country|republic|kingdom|sovereign state|state of the United States|emirate|sultanate)\b/i.test(sn.g || ''))));
  // the lowercase is only a form of a rarer word (alan = alaunt, maria = plural of mare): the name wins;
  // a form of a commoner word (centre = center, flowers = flower) keeps the lowercase
  // (a given name with its own etymology, such as Maria or Eva, also wins over a plural or dialect spelling)
  const capGiven = !!capC && capC.gs.some((g) => g.entries.some((e) => e.p === "name" && (e.x || "").trim() && e.s.some((sn) => /given name/i.test(sn.g || ""))));
  const lowTargets = lower ? lower.gs.flatMap((g) => g.entries.flatMap((e) => e.s)).map((x) => ((x.a && x.a[0]) || (x.f && x.f[0]) || '').toLowerCase()).filter(Boolean) : [];
  const lowOnlyForms = !!lower && lower.gs.every((g) => g.onlyAlt || g.onlyForm || g.onlyAbbr || g.empty || g.onlyName) && !lowTargets.some((t) => inflectionCandidates(word).includes(t)) && (lowTargets.every((t) => (RANK.get(t) ?? 1e9) > 4 * (RANK.get(word) ?? 1e9) + 3000) || capGiven);
  // a given name (Brian, Dave, Andy) over a lowercase word with at most one ordinary sense (dialect "brian")
  // a capitalised spelling with no etymology text of its own (the surname Jeans) never beats a lowercase word
  // that has an ordinary sense and its own text (jeans, the trousers)
  const hasText = (gs) => gs.some((g) => !g.onlyName && g.entries.some((e) => (e.x || '').trim().length > 20));
  const capBare = !!capC && capC.gs.every((g) => g.onlyName || g.onlyForm) && !capC.gs.some((g) => g.entries.some((e) => (e.x || '').trim().length > 20));
  const capWins = capC && !(capBare && lowPlain >= 1 && hasText(lower?.gs || [])) && ((lowOnlyForms && capNames > 0) || (capGiven && lowPlain <= 1) || (country && lowPlain <= 2) || (capNames >= 3 * Math.max(1, lowU) && lowPlain <= 3) || usefulScore(capC.gs) > 1.6 * lowU || (lowPlain === 0 && usefulScore(capC.gs) >= 2.5));
  if (lower && (usefulScore(lower.gs) >= 2.5 || (capBare && lowPlain >= 1 && hasText(lower.gs))) && !capWins) ({ s: spelling, gs: groups } = lower);
  else if (capC && (usefulScore(capC.gs) > usefulScore(lower?.gs || []) || capNames > 0)) {
    ({ s: spelling, gs: groups } = capC);
    allowNames = capNames > 0 && usefulScore(capC.gs) < 2.5; // Canadian the adjective, not the river
  } else {
    for (const c of cands) {
      const useful = c.gs.filter((g) => !g.onlyName && !g.onlyAbbr && !g.empty);
      if (useful.length) { groups = c.gs; spelling = c.s; break; }
      if (!groups.length) { groups = c.gs; spelling = c.s; }
    }
  }
  if (!groups.length) return null;
  const g = allowNames ? [...groups].sort((a, b) => (b.onlyName ? 1 : 0) - (a.onlyName ? 1 : 0) || b.score - a.score)[0] : chooseGroup(groups);
  return resolveGroup(word, depth, spelling, groups, g);
}
/** One etymology (group g of `spelling`) turned into a resolution: its chain, or a stated origin. */
function resolveGroup(word, depth, spelling, groups, g) {
  const names = groups.every((x) => x.onlyName);
  const abbrs = groups.every((x) => x.onlyAbbr || x.onlyName);
  const e = repEntry(g);
  const prose = proseOf(e);
  // a spelling whose senses all say "(standard / alternative) spelling of X": X is the word to show
  let altTarget = null;
  if (g.onlyAlt) {
    for (const s of g.entries.flatMap((x) => x.s)) {
      const t = (s.a && s.a[0]) || s.g.match(REF_RE)?.[1];
      if (t && t.toLowerCase() !== word && !t.includes(' ')) { altTarget = t.toLowerCase(); break; }
    }
  }
  // meanings of the chosen etymology and the first meaning of each other one (for the audit files)
  const glossOf = (x) => x.entries.flatMap((y) => y.s).map((y) => y.g).filter(Boolean);
  const info = { spelling, group: g.key, groups: groups.length, text: prose, names, abbrs, altTarget, senses: glossOf(g).slice(0, 3), others: groups.filter((x) => x !== g).map((x) => glossOf(x)[0]).filter(Boolean).slice(0, 5) };
  info.raw = [prose, e.x || '', ...(e.T || []).flatMap((t) => [...(Array.isArray(t[1]) ? t[1] : Object.values(t[1] || {})), t[2] || ''])].join(' ');
  const { hops, stoppedBy } = chainFromEntry(e, nameToCode, LANGS);
  // Phase 3 item 7: a word made in English (or Old/Middle English) from whole English words: each part's
  // journey (something = some + thing); prefix/suffix + one word: that word's journey after the English steps
  const cp = depth === 0 && !NO_COMPOUND.has(word) ? compoundParts(e, prose, word) : null;
  // (Phase 3 review A2: a calque step is a model, not an ancestor: because = by + cause, modelled on Old French
  // par cause, is drawn through by and cause, never coloured by the model)
  const calHops = hops.filter((h) => h.rel === 'cal');
  if (hops.length && cp && hops.every((h) => ENGLISH_STAGES.has(h.code) || h.rel === 'cal') && hops.some((h) => h.rel !== 'cal')) {
    const stated = hops.filter((h) => h.rel !== 'cal').map((h) => `${LANGS[h.code]?.name || h.code} ${h.form}`).join(', from ');
    const model = calHops.length ? ` Modelled on ${calHops.map((h) => `${LANGS[h.code]?.name || h.code} ${h.form}`).join(', ')}.` : '';
    // (only a word made in Middle or modern English: husband goes back to Old English hūsbonda, its own
    // ancestor, so it keeps that line; the Old Norse model is dropped, not drawn as a parent)
    // (round 2, R2: an Old English compound with modern parts is a compound too, today = tō + dæġ → to + day;
    // only a calque with its own Old English word, husband, keeps its line)
    if (cp.full.length >= 2 && !(calHops.length && hops.some((h) => h.code === 'ang' && h.rel !== 'cal'))) return { ...info, kind: 'compound', parts: cp.full, note: `From ${stated}; formed from ${cp.parts.join(' + ')}.${model}`, hops: [] };
    if (calHops.length) hops.splice(0, hops.length, ...hops.filter((h) => h.rel !== 'cal'));
    if (cp.full.length === 1) {
      const sub = resolveSpelling(cp.full[0], depth + 1);
      // the base must be the same Old English word the entry names (evening < ǣfnung < ǣfen "evening", not
      // the adjective even < efn): when both have an Old English step, the base's must appear in the text
      const fo = (s) => String(s).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/^\*/, '');
      const oeSub = sub?.hops.find((h) => h.code === 'ang' && h.rel !== 'root');
      const sameOE = !oeSub || !hops.some((h) => h.code === 'ang') || fo(info.raw).includes(fo(oeSub.form));
      if (sub && sub.hops.length && sameOE) return { ...info, kind: 'direct', hops: [...hops, { code: 'en', form: cp.full[0], rel: 'root', gloss: cp.parts.join(' + ') }, ...sub.hops.filter((h) => h.rel !== 'root')], stoppedBy };
    }
  }
  if (hops.length) {
    // a chain whose first step is an English form of the word (rare) is fine; otherwise as is
    return { ...info, kind: 'direct', hops, stoppedBy };
  }
  if (cp && cp.full.length >= 2) return { ...info, kind: 'compound', parts: cp.full, note: `Formed in English from ${cp.parts.join(' + ')}.`, hops: [] };
  // ----- entries without an ancestor chain -----
  const allSenses = g.entries.flatMap((x) => x.s);
  // 1) the senses say it is another spelling / form of X
  const plainN = allSenses.filter((s) => !isAltOf(s) && !isFormOf(s) && !s.t?.some((t) => ABBR_TAGS.has(t) || WEAK_TAGS.has(t))).length;
  // (an entry with its own etymology text and ordinary meanings is not a variant: shed, basement, lightning;
  // a spelling entry without text, such as centre or labor, still is)
  if (depth < 2 && (plainN === 0 || !prose.trim())) {
    const weak = (s) => (s.t?.some((t) => ABBR_TAGS.has(t) || WEAK_TAGS.has(t)) ? 1 : 0);
    for (const s of [...allSenses].sort((a, b) => weak(a) - weak(b))) {
      const target = ((s.a && s.a[0]) || (s.f && s.f[0]) || (s.g.match(REF_RE)?.[1] ?? '')).split('//')[0] || null; // champion//championship
      if (!target || target.toLowerCase() === word) continue;
      const t = target.toLowerCase().replace(/[.’]/g, (c) => (c === '’' ? "'" : '')).trim();
      if (!t || t === word) continue;
      const sub = resolveSpelling(t, depth + 1);
      if (sub && (sub.hops.length || sub.kind !== 'none')) return { ...info, kind: 'variant', variantOf: t, hops: sub.hops, note: sub.note, sub };
    }
  }
  // 2) clipping / abbreviation / contraction / back-formation of X
  let shortOf = null;
  for (const [name, args] of e.T) if (SHORT_TPL.has(name) && args['1'] === 'en') { shortOf = { how: name.replace(/ of$/, ''), target: cleanTerm(args['2']).split('//')[0] }; break; }
  if (!shortOf) {
    const m = prose.match(SHORT_RE);
    if (m) shortOf = { how: m[1].toLowerCase(), target: m[2].replace(/[.,;]+$/, '') };
  }
  if (shortOf && shortOf.target && depth < 2) {
    const howWord = /abbrev/.test(shortOf.how) ? 'abbreviation of' : /contr/.test(shortOf.how) ? 'contraction of' : /back/.test(shortOf.how) || shortOf.how === 'bf' ? 'back-formation from' : /ellipsis/.test(shortOf.how) ? 'shortened from' : 'clipping of';
    const tgt = shortOf.target;
    const single = !tgt.includes(' ');
    // the clipping keeps a part of the compound other than its head (radio < radio- of radiotelegraphy)
    const keep = single && !/back/.test(howWord) ? clipKeep(word, tgt) : null;
    if (keep) return { ...info, kind: 'short', hops: [{ code: 'en', form: tgt, rel: 'root', gloss: `${howWord} ${tgt}` }, { code: 'en', form: keep.form, rel: 'root', gloss: keepGloss(word, keep.form, tgt) }, ...keep.hops.filter((h) => h.rel !== 'root')], note: '' };
    const sub = single ? resolveSpelling(tgt.toLowerCase(), depth + 1) : null;
    const root = ['en', tgt, 'root', howWord + ' ' + tgt];
    if (sub && sub.hops.length) return { ...info, kind: 'short', hops: [{ code: 'en', form: tgt, rel: 'root', gloss: `${howWord} ${tgt}` }, ...sub.hops.filter((h) => h.rel !== 'root')], note: '' };
    // multi-word source (electronic mail): follow its last word when that word is a plain English word
    const parts = tgt.split(/\s+/);
    const head = parts[parts.length - 1].toLowerCase();
    void root;
    return { ...info, kind: 'note', hops: [], note: `${cap(howWord)} ${tgt}.`, headHint: head };
  }
  // 2b) "transferred use of the personal name Jack", "from the given name John": follow the name's own entry
  {
    const m = prose.match(/\b(?:personal|given|male given|female given|proper|first)\s+name\s+([A-Z][\p{L}'-]+)/u) || prose.match(/^Transferred use of\s+(?:the\s+)?([A-Z][\p{L}'-]+)\b/u);
    // never a language name ("From Latin historicus" is not "from the name Latin")
    if (m && depth < 2 && !nameToCodeMap.has(m[1])) {
      const nm = m[1];
      const sub = byWord.has(nm) ? resolveSpellingCap(nm, depth + 1) : null;
      if (sub && sub.hops.length) return { ...info, kind: 'name', hops: [{ code: 'en', form: nm, rel: 'root', gloss: 'from the name ' + nm }, ...sub.hops.filter((h) => h.rel !== 'root')] };
    }
  }
  // 3) affixes and compounds stated by templates or the text
  const parts = affixParts(e, prose);
  if (parts) {
    const bases = parts.ps.filter((p) => !isAffixStr(p));
    const desc = parts.ps.join(' + ');
    // the base is a foreign word (From Latin historicus + -al): one borrowed step to it
    if (bases.length === 1 && parts.langOf?.[bases[0]] && LANGS[parts.langOf[bases[0]]]) {
      const code = parts.langOf[bases[0]];
      let form = bases[0];
      if (LANGS[code].recon && !form.startsWith('*')) form = '*' + form;
      return { ...info, kind: 'derived', hops: [{ code, form, rel: 'bor', gloss: desc.replace(bases[0], '…') === desc ? '' : 'with English ' + parts.ps.filter((p) => p !== bases[0]).join(' ') }] };
    }
    if (bases.length === 1 && depth < 2) {
      const b = bases[0];
      const bl = b.toLowerCase();
      // a capitalised base is a name (Harry + -son, Nick + -son, Rick + -y): its own entry, not the verb harry
      let sub = null;
      if (bl !== word && /^\p{Lu}/u.test(b) && byWord.has(b) && !FORCE_SPELLING[bl]) {
        FORCE_SPELLING[bl] = b;
        try { sub = resolveSpellingInner(bl, depth + 1); } finally { delete FORCE_SPELLING[bl]; }
        if (sub && !sub.hops.length) sub = null;
      }
      if (!sub) sub = bl !== word ? resolveSpelling(bl, depth + 1) ?? resolveSpelling(lemmaGuess(bl), depth + 1) : null;
      if (sub && sub.hops.length) return { ...info, kind: 'derived', hops: [{ code: 'en', form: b, rel: 'root', gloss: desc }, ...sub.hops.filter((h) => h.rel !== 'root')] };
    }
    const kindWord = parts.name === 'blend' ? 'Blend of' : 'Formed in English from';
    return { ...info, kind: 'note', hops: [], note: `${kindWord} ${desc}.` };
  }
  // 4) unknown, imitative, coinages, anything else: the stated origin as a note
  const tnames = e.T.map((t) => t[0]);
  if (tnames.some((n) => ONOM_TPL.has(n)) || /\b(onomatopoeic|imitative|echoic|sound-symbolic)\b/i.test(prose.slice(0, 200))) return { ...info, kind: 'imitative', hops: [], note: firstSentence(prose) };
  if (tnames.some((n) => UNK_TPL.has(n)) || /\b(origin unknown|unknown origin|uncertain origin|origin uncertain|obscure origin|origin obscure|of unclear origin)\b/i.test(prose)) return { ...info, kind: 'unknown', hops: [], note: firstSentence(prose) };
  if (prose) return { ...info, kind: 'note', hops: [], note: firstSentence(prose) };
  return { ...info, kind: 'none', hops: [], note: '' };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const ENGLISH_STAGES = new Set(['en', 'enm', 'ang']);
// words whose stated parts are an old analysis, not two words a reader would see in them (about = on + but)
const NO_COMPOUND = new Set(strip(readJson('data/compound-exceptions.json')).words || []);
/** A whole English word a compound can be drawn through (not an affix, not a name, not the word itself). */
// (Milestone 1: nor a spelling decided by hand to show as an abbreviation or a name: never = ne + ever must not
// show "ne: short for northeast or Nebraska" as one of its parts; never then keeps its own line)
const fullWord = (p, word) => /^[a-z][a-z']*[a-z]$|^[a-z]$/.test(p) && p !== word && !(DEC.get(p)?.abbr || DEC.get(p)?.name) && (byWord.get(p) || []).some((e) => e.p !== 'name' && e.p !== 'suffix' && e.p !== 'prefix');
/**
 * The parts an entry says a word is made of, when they are English: compound/affix/surface-analysis templates,
 * the {{etymon}} outline's ":af"/":com", or the text ("equivalent to some + thing", "From web + site").
 * Returns { parts, full } (full = the whole-word parts), or null.
 */
function compoundParts(e, prose, word) {
  const lists = [];
  // (Phase 3 build 3: a modern spelling decided by hand to show as an abbreviation or a name, "ne" = "Short for
  // northeast or Nebraska", is never a part: never = Old English ne + ǣfre must not show that note)
  const OLD_MODERN = { get: (k) => { const w = OLD_MODERN_ALL.get(k); return w && (DEC.get(w)?.abbr || DEC.get(w)?.name) ? undefined : w; } };
  for (const [name, args] of e.T) {
    // Round 2 R2: an Old or Middle English compound template (wīf + mann) counts when its parts became modern words
    if ((args['1'] === 'ang' || args['1'] === 'enm') && AFFIX_TPL.has(name)) {
      const ps = [];
      for (let i = 2; i < 10; i++) {
        const v = cleanTerm(String(args[String(i)] ?? ''));
        if (!v) continue;
        if (/^-|-$/.test(v)) { ps.push(v); continue; }
        ps.push(OLD_MODERN.get(args['1'] + ':' + foldOld(v)) ?? '?');
      }
      if (ps.length >= 2 && !ps.includes('?')) lists.push(ps);
      continue;
    }
    if (args['1'] !== 'en') continue;
    if (AFFIX_TPL.has(name) || (name === 'etymon' && /^:(?:af|com|compound|surf|blend)$/.test(String(args['2'] || '')))) {
      const ps = [];
      for (let i = name === 'etymon' ? 3 : 2; i < 10; i++) {
        let v = cleanTerm(String(args[String(i)] ?? ''));
        if (!v || /^[a-z-]+:[^:]/.test(v) && !v.startsWith('en:')) { if (v) ps.push('?'); continue; }
        v = v.replace(/^en:/, '');
        ps.push(name === 'suffix' || name === 'suf' ? (i === 2 ? v : '-' + v.replace(/^-/, '')) : name === 'prefix' || name === 'pre' ? (i === 2 ? v.replace(/-?$/, '-') : v) : v);
      }
      if (ps.length >= 2 && !ps.includes('?')) lists.push(ps);
    }
  }
  const m = prose.match(/\b(?:equivalent to|[Ff]rom|surface analysis,)\s+(-?[\p{L}'-]+-?)(?:\s*\([^)]*\))?\s*\+\s*(-?[\p{L}'-]+-?)(?:(?:\s*\([^)]*\))?\s*\+\s*(-?[\p{L}'-]+-?))?/u);
  if (m) lists.push([m[1], m[2], m[3]].filter(Boolean));
  // Round 2 R2: the text's "from wīf + menn" where the parts are Old/Middle English forms of modern words
  if (m) {
    // (Phase 3 build 3: the Middle English index only for a text that names Middle English parts: Old English dūn
    // "hill" is not Middle English dun "grey-brown")
    const me = /Middle English [^.]{0,80}\+/.test(prose) && !/Old English [^.]{0,80}\+/.test(prose);
    const old = [m[1], m[2], m[3]].filter(Boolean).map((p) => (/^-|-$/.test(p) ? p : (me ? OLD_MODERN.get('enm:' + foldOld(p)) : OLD_MODERN.get('ang:' + foldOld(p))) ?? '?'));
    if (!old.includes('?') && old.join() !== [m[1], m[2], m[3]].filter(Boolean).join()) lists.push(old);
  }
  for (const ps of lists) {
    const low = ps.map((p) => p.toLowerCase());
    if (low.some((p, i) => p !== ps[i])) continue; // a capitalised part is a name
    const full = low.filter((p) => fullWord(p, word));
    const affixes = low.filter((p) => /^-|-$/.test(p));
    if (full.length + affixes.length !== low.length) continue; // a part that is neither (a foreign word, a lost word)
    if (full.length >= 1) return { parts: low, full };
  }
  return null;
}

/** The parts an entry says a word is built from (radio- + telegraphy), from its templates or "From A + B". */
function affixParts(e, prose) {
  // "surface analysis" templates are a modern re-reading, used only when nothing else is given
  const affixT = e.T.filter((t) => AFFIX_TPL.has(t[0]) && t[1]['1'] === 'en').sort((a, b) => Number(a[0].startsWith('surf')) - Number(b[0].startsWith('surf')));
  for (const [name, args] of affixT) {
    const ps = [];
    const langOf = {}; // part -> language code from an inline <lang:xx> modifier (historicus<lang:la>)
    for (let i = 2; i < 10; i++) {
      const rawArg = String(args[String(i)] ?? '');
      const v = cleanTerm(rawArg);
      if (!v) continue;
      const p = name === 'suffix' || name === 'suf' ? (i === 2 ? v : '-' + v.replace(/^-/, '')) : name === 'prefix' || name === 'pre' ? (i === 2 ? v.replace(/-?$/, '-') : v) : v;
      const lm = rawArg.match(/<lang:([^>]+)>/) || (args['lang' + (i - 1)] ? [null, String(args['lang' + (i - 1)])] : null);
      if (lm) langOf[p] = normCode(lm[1]);
      ps.push(p);
    }
    if (ps.length >= 2 && ps.every((p) => p !== '-' && p !== '')) return { name, ps, langOf };
  }
  const m = prose.match(/^From\s+([\p{L}'-]+)(?:\s*\([^)]*\))?\s*\+\s*(-?[\p{L}'-]+-?)/u);
  return m ? { name: 'text', ps: [m[1], m[2]] } : null;
}

/**
 * Phase 2 review: a clipping keeps one part of a compound, and its history is that part's history
 * (radio < radiotelegraphy keeps radio-, Latin radius; photo < photograph keeps photo-, Greek φῶς).
 * Returns the kept part and its chain, or null when no part other than the head matches the clipped
 * word (plane < aeroplane keeps plane, the head: the usual path already follows it).
 */
function clipKeep(word, target) {
  const t = target.toLowerCase();
  const sp = spellings(t);
  if (!sp.length || t === word) return null;
  const gs = groupsFor(sp[0]);
  if (!gs.length) return null;
  const e = repEntry(chooseGroup(gs));
  const parts = affixParts(e, proseOf(e));
  if (!parts || parts.ps.length < 2) return null;
  const score = (p) => {
    const bare = p.replace(/^-|-$/g, '').toLowerCase();
    if (bare === word) return 3;
    if (Math.min(bare.length, word.length) >= 3 && (bare.startsWith(word) || word.startsWith(bare))) return 2;
    if (word.length >= 3 && bare.endsWith(word)) return 1;
    return 0;
  };
  let best = -1, bestS = 0;
  // a capitalised part is a name (Japan in Japanese, Sodom in sodomite): never followed
  parts.ps.forEach((p, i) => { const s = /^\p{Lu}/u.test(p) ? 0 : score(p); if (s > bestS) { bestS = s; best = i; } });
  if (best < 0) return null;
  const last = best === parts.ps.length - 1;
  const p = parts.ps[best];
  const bare = p.replace(/^-|-$/g, '').toLowerCase();
  // a word plus endings only (mathematic + -s, examine + -ation): the whole word's own chain already is
  // that word's journey, often a longer one; only a combining form (photo-) or a compound part is taken.
  // A kept ending (phone < tele- + -phone) is followed too: the whole word's chain may end in the other part
  if (!last && !/-$/.test(p) && parts.ps.slice(best + 1).every((x) => /^-/.test(x))) return null;
  for (const f of last ? [p.toLowerCase(), '-' + bare, bare] : [p.toLowerCase(), bare + '-', bare]) {
    if (f === word || (f !== bare && OVERRIDES[f] === undefined && !byWord.has(f))) continue;
    const r = resolveSpelling(f, 1);
    if (r && r.hops.length) return { form: f, hops: r.hops };
  }
  return null;
}
const keepGloss = (word, part, whole) => `${word} keeps ${part}, one part of ${whole}`;
/** Resolve a capitalised spelling (a given name) directly, names allowed. */
function resolveSpellingCap(nm, depth) {
  const gs = groupsFor(nm);
  if (!gs.length) return null;
  const g = [...gs].sort((a, b) => (b.onlyName ? 1 : 0) - (a.onlyName ? 1 : 0) || b.score - a.score)[0];
  const { hops } = chainFromEntry(repEntry(g), nameToCode, LANGS);
  return { hops };
}
function lemmaGuess(w) {
  if (w.endsWith('ing')) return w.slice(0, -3);
  if (w.endsWith('ed')) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

// ---------- lemmas (inflections and spelling variants) ----------
const lemmas = { gonna: 'go', wanna: 'want', gotta: 'get', gimme: 'give' };
for (const [form, base] of Object.entries(IRREG)) lemmas[form] = base;
const FORM_OF_RE = /\b(plural|third-person singular|present participle|past participle|simple past|past tense|comparative|superlative|gerund|inflection|participle|possessive)\b[^.]*?\bof\s+([\p{L}'-]+)/iu;
/** The base of an inflected form, from the dictionary's own "plural of X" senses. */
function formBase(word) {
  // the capitalised spelling (This = plural of the surname Thi) only counts when the word itself has no entry
  const own0 = groupsFor(word).filter((g) => !g.onlyForm && !g.onlyName && !g.empty);
  for (const s of own0.length ? [word] : spellings(word)) {
    const es = byWord.get(s) || [];
    // only when the word has no etymology of its own besides being a form
    const gs = groupsFor(s);
    const own = gs.filter((g) => !g.onlyForm && !g.onlyName && !g.empty);
    // a word with an everyday meaning of its own (this, us, gas, extra) is not a form of a rarer word
    // (thi, u, ga): only a form-of sense in the word's main etymology counts then
    // (thi, u, ga): a form-of sense counts only if its etymology has at least as many senses as the main one
    // (harder = comparative of hard outweighs the fish "haarder"; "this" outweighs "plural of thi")
    const mainG = own.length ? chooseGroup(gs) : null;
    const nSenses = (g) => g.entries.reduce((a, x) => a + x.s.length, 0);
    const groupOf = new Map(gs.flatMap((g) => g.entries.map((x) => [x, g])));
    const found = [];
    for (const e of es) for (const sn of e.s) {
      if (mainG && groupOf.get(e) !== mainG && nSenses(groupOf.get(e)) < nSenses(mainG)) continue;
      if (!isFormOf(sn)) continue;
      // "obsolete past tense of rise" (roses), dialectal or misspelt forms: not when the word has anything else
      if (sn.t?.some((t) => WEAK_TAGS.has(t)) && (own.length || spellings(word).length > 1)) continue;
      let t = (sn.f && sn.f[0]) || sn.g.match(FORM_OF_RE)?.[2];
      if (t && t.includes(' ') && !byWord.has(t)) t = t.split(' ')[0];
      if (!t || t.toLowerCase() === word) continue;
      if (own.length && !FORM_OF_RE.test(sn.g)) continue;
      const base = t.toLowerCase();
      const rb = RANK.get(base) ?? 1e9, rw = RANK.get(word) ?? 1e9;
      // "paris" as the plural of the rare "pari": the name Paris is meant, not a form of a rarer word
      if (s === word && !own0.length && rb > rw && spellings(word).some((x) => x !== word && groupsFor(x).some((g) => !g.onlyForm && !g.empty))) return null;
      // a form of a much commoner word wins over a thin etymology of its own (harder: comparative of hard, not the fish)
      const ownSenses = own.reduce((a, g) => a + g.entries.reduce((b, x) => b + x.s.length, 0), 0);
      found.push({ base, rb, pos: e.p, ownEtymology: own.length > 0 && !(rb < rw && ownSenses <= 2) });
    }
    // imagined: "past of imagin" and "past of imagine": the commoner base
    if (found.length) return found.sort((a, b) => a.rb - b.rb)[0];
  }
  return null;
}
function inflectionCandidates(w) {
  const c = [];
  const dbl = (s) => (s.length > 2 && s[s.length - 1] === s[s.length - 2] && !/[aeiou]/.test(s[s.length - 1]) ? s.slice(0, -1) : null);
  if (w.endsWith("'s")) c.push(w.slice(0, -2));
  if (w.endsWith("s'")) c.push(w.slice(0, -1));
  if (w.endsWith('ies')) c.push(w.slice(0, -3) + 'y');
  if (w.endsWith('ied')) c.push(w.slice(0, -3) + 'y');
  if (w.endsWith('ier')) c.push(w.slice(0, -3) + 'y');
  if (w.endsWith('iest')) c.push(w.slice(0, -4) + 'y');
  if (w.endsWith('es')) c.push(w.slice(0, -2));
  if (w.endsWith('s') && !w.endsWith('ss')) c.push(w.slice(0, -1));
  for (const suf of ['ing', 'ed', 'er', 'est']) {
    if (!w.endsWith(suf) || w.length < suf.length + 2) continue;
    const s = w.slice(0, -suf.length);
    c.push(s, s + 'e');
    const d = dbl(s);
    if (d) c.push(d);
  }
  return c.filter((x) => x.length >= 2);
}

// ---------- resolve every listed word ----------
const SHORT_OK = new Set('a i an as at be by do go he if in is it me my no of oh ok on or so to up us we ox ax ye lo tv uk us dj pc id'.split(' '));
const res = new Map(); // word -> resolution
const shipWords = new Set();
for (const w of WORDS) {
  if (w.includes("'")) continue; // contractions and possessives are split by the tokenizer
  shipWords.add(w);
}
for (const w of Object.keys(OVERRIDES)) shipWords.add(w);

const VIA = {}; // word -> the word whose own history it shows (bits -> bit, while bit itself maps to bite; liked -> the verb like)
const VIA_POS = {};
// short abbreviations (mt, hr, cd): one word stands for several; say so instead of picking one expansion
const ABBR_NOTE = {};
const ABBR_RE = /^(?:An?\s+)?(?:abbreviation|initialism|acronym|clipping|ellipsis|short form|shortening)\s+of\s+([^.;(]+?)\s*(?:[.;(]|$)/i;
for (const w of shipWords) {
  if (w.length > 4 || SHORT_OK.has(w) || OVERRIDES[w] !== undefined || lemmas[w] || !/^[a-z]+$/.test(w)) continue;
  const lowSenses = (byWord.get(w) || []).flatMap((e) => e.s);
  if (lowSenses.some((sn) => !isAltOf(sn) && !isFormOf(sn) && !sn.t?.some((t) => ABBR_TAGS.has(t)))) continue;
  // a plural or verb form (uses, hits, puts) is that word's form, not an acronym (USES)
  if (lowSenses.some((sn) => isFormOf(sn))) continue;
  const cap = w[0].toUpperCase() + w.slice(1);
  if ((byWord.get(cap) || []).some((e) => e.p === 'name' && e.s.some((sn) => !sn.t?.some((t) => ABBR_TAGS.has(t)) && !ABBR_RE.test(sn.g)))) continue;
  const exp = [];
  // dotted spellings first (Jr. = junior, hr. = hour, p.m.), then Mt, MT, mt
  for (const sp of [w + '.', cap + '.', w.split('').join('.') + '.', w.toUpperCase().split('').join('.') + '.', cap, w.toUpperCase(), w]) {
    for (const e of byWord.get(sp) || []) for (const sn of e.s) {
      const isAb = sn.t?.some((t) => ABBR_TAGS.has(t)) || ABBR_RE.test(sn.g);
      if (!isAb) continue;
      const x = (sn.a && sn.a[0]) || sn.g.match(ABBR_RE)?.[1];
      if (!x || x.length > 40 || /^(?:it|this|that|the above)$/i.test(x)) continue;
      if (!exp.some((y) => y.toLowerCase() === x.toLowerCase())) exp.push(x);
    }
  }
  if (!exp.length) continue;
  const list = exp.slice(0, 3);
  ABBR_NOTE[w] = list.length === 1 ? `Short for ${list[0]}.` : `Short for ${list.slice(0, -1).join(', ')} or ${list[list.length - 1]}, among other uses.`;
}
// a capitalised name (Alan, Maria, Vegas) over a rare lowercase look-alike that is not a common word
const hasCapEntry = (w) => spellings(w).some((x) => x !== w && groupsFor(x).some((g) => !g.empty && !g.onlyForm && !g.onlyAlt));
const hasCapName = (w) => spellings(w).some((x) => x !== w && groupsFor(x).some((g) => g.onlyName));
// (flowers -> flower stays: a regular inflection is never a look-alike, even with a surname Flowers)
const rareTarget = (w, t) => !inflectionCandidates(w).includes(t) && ((!RANK.has(t) && hasCapEntry(w)) || (hasCapName(w) && (RANK.get(t) ?? 1e9) > 4 * (RANK.get(w) ?? 1e9) + 3000));
// ---------- Phase 3 (P3.2 items 1, 2, 3, 8): sense and inflection decisions ----------
// data/senses.json (multi-origin spellings) and data/inflections.json (inflected forms): which etymology or
// base word each sense shows, everyday alternatives, personal names and abbreviations. See scripts/p3/.
const DECISIONS = { ...strip(readJson('data/senses.json')), ...strip(readJson('data/inflections.json')) };
const posClass = (p) => (p === 'modal' || p === 'aux' ? 'verb' : p === 'article' ? 'det' : p || '');
/** The real group key for a decision's "spelling:key" ("x" stands for the one unnumbered etymology). */
function groupKey(gref) {
  const i = gref.lastIndexOf(':');
  const sp = gref.slice(0, i), key = gref.slice(i + 1);
  const gs = byWord.has(sp) ? groupsFor(sp) : [];
  // 'x' (an unnumbered etymology): the unnumbered group with etymology text, not a bare entry with none (winter)
  const g = key === 'x' ? gs.filter((x) => x.key.startsWith('x')).sort((p, q) => Number(q.key.length > 1) - Number(p.key.length > 1) || q.score - p.score)[0] : gs.find((x) => x.key === key);
  return g ? { sp, key: g.key } : null;
}
const DEC = new Map(); // word -> { senses: [{ pos, label, via? , gk? }], name?, abbr?, lemmaOnly? }
const LEMMA_POS = {}; // inflected form -> the part of speech of its base it belongs to (drank -> verb)
const decisionProblems = [];
const SUPPLETIVE_FORMS = new Set(['better', 'best', 'worse', 'worst', 'went', 'was', 'were', 'am', 'is', 'are', 'been', 'would', 'could', 'should', 'might', 'must', 'ought']);
for (const [w, d] of Object.entries(DECISIONS)) {
  if (!shipWords.has(w)) continue;
  // a hand override (data/overrides.json) wins, except over a decision with several meanings: then the override
  // replaces only the meaning it belongs to (see OVERRIDE_INTO below) and the visitor keeps the everyday one first
  if (OVERRIDES[w] !== undefined && (d.name || d.abbr || !((d.senses || []).length > 1))) continue;
  if (d.name || d.abbr) { DEC.set(w, d); delete lemmas[w]; delete VIA[w]; continue; }
  const ss = [];
  for (const s0 of d.senses || []) {
    // Phase 3 review A5: a meaning labelled as a form of a verb ("past tense of eat") follows that verb, never a
    // stub of its own (ate drawn as et? < ǣt? < *āt?); suppletive forms (went, was) keep their own history
    const fm = !s0.via && /^(?:past tense|simple past|past participle|present participle|present|plural|third-person singular)(?: and past participle)? of ([a-z]+)$/i.exec(s0.label || '');
    // (read, "past tense of read": its own meaning of the same part of speech, the present read)
    const same = fm && fm[1] === w ? (d.senses || []).find((x) => x !== s0 && x.g && posClass(x.pos) === posClass(s0.pos)) : null;
    const s = fm && fm[1] !== w && !SUPPLETIVE_FORMS.has(w) ? { ...s0, via: fm[1] } : same ? { ...s0, g: same.g } : s0;
    if (s.via) { const v = s.via.toLowerCase(); if (v !== w && (byWord.has(v) || OVERRIDES[v] !== undefined || lemmas[v])) ss.push({ ...s, via: v }); else decisionProblems.push(`${w}: via ${v} unknown`); continue; }
    const gk = s.g ? groupKey(s.g) : null;
    if (gk) ss.push({ ...s, gk, cap: gk.sp !== w && gk.sp.toLowerCase() === w });
    else decisionProblems.push(`${w}: ${s.g} not found`);
  }
  if (!ss.length) continue;
  if (ss.length === 1 && ss[0].via) {
    lemmas[w] = ss[0].via; LEMMA_POS[w] = posClass(ss[0].pos); shipWords.add(ss[0].via); delete VIA[w];
    DEC.set(w, { ...d, senses: ss, lemmaOnly: true });
    continue;
  }
  DEC.set(w, { ...d, senses: ss });
  delete lemmas[w]; delete VIA[w];
  for (const s of ss) if (s.via) shipWords.add(s.via);
}
console.log(`Phase 3 decisions applied: ${DEC.size} words; problems ${decisionProblems.length}`);
writeFileSync('data/raw/p3/decision-problems.txt', decisionProblems.join('\n') + '\n');
// inflections and spelling variants first: they point at a base word, which is shipped too
const variantPairs = [];
for (const w of [...shipWords]) {
  if (lemmas[w] || DEC.has(w) || OVERRIDES[w] !== undefined || ABBR_NOTE[w]) continue;
  const fb0 = formBase(w);
  const fb = fb0 && rareTarget(w, fb0.base) ? null : fb0;
  const r0 = resolveSpelling(w);
  const r = r0 && r0.kind === 'variant' && rareTarget(w, r0.variantOf) ? { ...r0, kind: 'none', variantOf: null } : r0;
  // keep a word's own etymology when it has a real one (building, feeling); else map to its base
  if (fb && !(r && r.kind === 'direct' && fb.ownEtymology)) {
    // liked: the base "like" is shown with its adjective etymology; a verb form needs the verb's
    if (fb.pos === 'verb' || fb.pos === 'noun') {
      const rb = resolveSpelling(fb.base);
      const chosen = rb && groupsFor(rb.spelling || fb.base).find((g) => g.key === rb.group);
      if (chosen && !chosen.entries.some((e) => e.p === fb.pos) && groupsFor(fb.base).some((g) => g !== chosen && g.entries.some((e) => e.p === fb.pos && e.s.some((sn) => !isFormOf(sn))))) {
        VIA[w] = fb.base; VIA_POS[w] = fb.pos; shipWords.add(fb.base); continue;
      }
    }
    lemmas[w] = fb.base; LEMMA_POS[w] = posClass(fb.pos); shipWords.add(fb.base); continue;
  }
  if (r && r.kind === 'variant' && r.variantOf) { lemmas[w] = r.variantOf; shipWords.add(r.variantOf); variantPairs.push([w, r.variantOf]); continue; }
  if (r && r.altTarget && r.altTarget !== w && !rareTarget(w, r.altTarget)) {
    const t = resolveSpelling(r.altTarget);
    if (t && t.hops.length >= r.hops.length) { lemmas[w] = r.altTarget; shipWords.add(r.altTarget); variantPairs.push([w, r.altTarget]); continue; }
  }
  if (!r) {
    const cands = [...new Set(inflectionCandidates(w))].filter((c) => c !== w && (c.length >= 3 || SHORT_OK.has(c)) && (WORDSET.has(c) || IRREG[c] || byWord.has(c)));
    cands.sort((a, b) => (RANK.get(a) ?? 1e6) - (RANK.get(b) ?? 1e6));
    const okc = cands.find((c) => resolveSpelling(c));
    if (okc) { lemmas[w] = okc; shipWords.add(okc); }
  }
}
// two words pointing at each other (trainer -> trainers -> trainer): the commoner one keeps its own entry
for (const [k, v] of Object.entries(lemmas)) {
  if (lemmas[v] !== k) continue;
  const keep = (RANK.get(k) ?? 1e9) <= (RANK.get(v) ?? 1e9) ? k : v;
  delete lemmas[keep];
  shipWords.add(keep);
}
// map lemma chains through (base of a base)
for (const [k, v] of Object.entries(lemmas)) {
  if (!lemmas[v] || lemmas[v] === k) continue;
  const ownV = IRREG[v] && !IRREG[k] && k.startsWith(v.replace(/e$/, '')) && groupsFor(v).some((g) => !g.onlyForm && !g.onlyName && !g.empty && !g.onlyAlt && g.score >= 3);
  if (ownV) { VIA[k] = v; delete lemmas[k]; continue; }
  lemmas[k] = lemmas[v];
}

const toHop = (h) => {
  let rel = h.rel;
  if (h.ult) rel += '~';
  if (h.uncertain) rel += '?';
  const out = [h.code, h.form, rel];
  if (h.gloss || h.year) out.push(h.gloss || null);
  if (h.year) out.push(h.year);
  return out;
};

// suppletive forms keep their own history (went < wend, was < wesan); other irregular forms use their base
const SUPPLETIVE = new Set(['better', 'best', 'worse', 'worst', 'went', 'was', 'were', 'am', 'is', 'are', 'been', 'would', 'could', 'should', 'might']);
const ownIrreg = (w) => IRREG[w] && SUPPLETIVE.has(w);
const raw = {};
const reasons = {}; // word -> resolution summary for reports
function entryOf(r) {
  if (!r) return undefined;
  if (r.kind === 'compound') return { c: r.parts, n: r.note };
  if (r.hops.length) return r.hops.map(toHop);
  if (r.kind === 'imitative') return r.note ? { note: r.note, kind: 'imitative' } : 'imitative';
  if (r.kind === 'unknown') return r.note ? { note: r.note, kind: 'unknown' } : 'unknown';
  return { note: r.note || 'No etymology is recorded for this word in Wiktionary.', kind: 'note' };
}
/** A decided sense ("can:n1"): that etymology's own resolution. */
function resolveForced(w, gk) {
  FORCED = { word: w, sp: gk.sp, key: gk.key };
  try { return resolveSpellingInner(w, 0); } finally { FORCED = null; }
}
const SENSE_LIST = {}; // word -> [{ label, pos, cap, via } | { label, pos, cap, e }] (two or more senses, or one via)
const NAME_RULE = [];
const PERSONAL = /\b(given name|surname|nickname|diminutive|pet form|hypocoristic)\b/i;
const PLACE = /\b(country|republic|kingdom|state of|city|town|village|capital|county|province|river|island|region|borough|district|suburb|port|lake|mountain|desert|sea|ocean|continent)\b/i;
const NAME_HAND = JSON.parse(readFileSync('data/names-hand.json', 'utf8'));
// a personal name listed by hand is a name note even where an older override gave it a journey (john, george)
for (const w of Object.keys(NAME_HAND.names)) delete OVERRIDES[w];
/**
 * A personal name (John, Harrison, Chris): the capitalised spelling's meanings are mostly given names or
 * surnames, the first is one (June is first the month) and none is a country; the lowercase spelling has no ordinary meaning of its own (only slang
 * such as john "toilet") and is not a form of another word (socks, harbour); there is no all-capitals
 * spelling (UN, IP, SEO). data/names-hand.json adds and removes words, each with a reason.
 */
function personalOnly(sp, w = sp.toLowerCase()) {
  if (NAME_HAND.not[w]) return false;
  if (NAME_HAND.names[w]) return true;
  // only the first etymology counts (Mary 1 is the name; Mary 2, a city in Turkmenistan, is another word)
  const all = byWord.get(sp) || [];
  const n0 = [...all.map((e) => Number(e.n) || 1)].sort((a, b) => a - b)[0];
  const es = all.filter((e) => (Number(e.n) || 1) === n0);
  const senses = es.flatMap((e) => e.s.map((s) => s.g || ''));
  const personal = senses.filter((g) => PERSONAL.test(g)).length;
  // Phase 3 review A4: one rule for every given name and surname (John and Mary alike): a spelling with a
  // given-name or surname meaning is a name unless it is also a place, a month or day, a people, a language or
  // a deity (June, Washington, Paris, Thor keep their recorded history); people of the Bible or saints named
  // by it (the Virgin Mary, John the Apostle) are persons, not other meanings
  const OTHER = /\b(country|republic|kingdom|state|city|town|village|county|province|river|island|region|month|day of the week|weekday|language|people|inhabitant|tribe|planet|god|goddess|deity|capital)\b/i;
  if (!senses.length || !personal || senses.some((g) => OTHER.test(g) && !PERSONAL.test(g))) return false;
  if (byWord.has(w.toUpperCase()) && w.length <= 4) return false;
  for (const e of byWord.get(w) || []) {
    if (e.p === 'name') continue;
    for (const s of e.s) {
      if (isFormOf(s) || isAltOf(s)) return false;
      if (!s.t?.some((t) => WEAK_TAGS.has(t) || t === 'slang' || t === 'informal' || t === 'colloquial' || t === 'vulgar' || t === 'derogatory')) return false;
    }
  }
  return true;
}
for (const w of shipWords) {
  // Phase 3 item 8: abbreviations and initialisms decided by hand (tv, uk, omg, brb): the expansion, no journey
  const ab = NAME_HAND.abbr[w];
  if (ab && OVERRIDES[w] === undefined) { raw[w] = { note: `Short for ${ab.for}.`, kind: 'abbr' }; reasons[w] = { kind: 'note', hops: [], abbrs: true }; continue; }
  if (NAME_HAND.names[w] && OVERRIDES[w] === undefined) { raw[w] = { note: `${cap(w)} is a personal name: it has no journey of its own here.`, kind: 'name' }; reasons[w] = { kind: 'note', hops: [], names: true }; NAME_RULE.push(w); continue; }
  const d = DEC.get(w);
  if (d && !d.lemmaOnly && (OVERRIDES[w] === undefined || d.senses.length > 1)) {
    if (d.name) { raw[w] = { note: `${cap(w)} is a personal name: it has no journey of its own here.`, kind: 'name' }; reasons[w] = { kind: 'note', hops: [], names: true }; continue; }
    if (d.abbr) { raw[w] = { note: `Short for ${d.abbr}.`, kind: 'abbr' }; reasons[w] = { kind: 'note', hops: [], abbrs: true }; continue; }
    const list = d.senses.map((s) => {
      const base = { label: s.label, pos: s.pos, cap: !!s.cap };
      if (s.via) return { ...base, via: s.via };
      // round 2 R4: a meaning decided on an etymology of the form itself that is only "plural of / third-person of
      // X" (tears: drops from the eyes; tears: rips) is X's meaning of that part of speech, never one shared guess
      {
        // (only an etymology with no text of its own: "are" has its own, Old English earun, and keeps it; the
        // meaning's own part of speech decides: tears 1 is "plural of tear (liquid from the eyes)" as a noun)
        const g = groupsFor(s.gk.sp).find((x) => x.key === s.gk.key);
        const mine = g && !g.entries.some((e) => (e.x || '').trim()) ? g.entries.filter((e) => posClass(e.p) === posClass(s.pos)) : [];
        const sn0 = mine.flatMap((e) => e.s)[0];
        const tgt = sn0 && isFormOf(sn0) ? ((sn0.f && sn0.f[0]) || '').toLowerCase() : null;
        if (tgt && /^[a-z]+$/.test(tgt) && tgt !== w && (byWord.has(tgt) || OVERRIDES[tgt] !== undefined)) { shipWords.add(tgt); return { ...base, via: tgt }; }
      }
      const r = resolveForced(w, s.gk);
      // Round 2 R4: the other parts of speech this meaning's etymology covers (fine "a penalty" is also the verb
      // to fine; present "a gift" also the verb to present), so a verb form or "to + word" can reach it
      const g = groupsFor(s.gk.sp).find((x) => x.key === s.gk.key);
      const other = new Set((g?.entries || []).filter((e) => POS_MAIN.has(e.p) && e.s.some((sn) => !isFormOf(sn) && !isAltOf(sn) && !sn.t?.some((t) => WEAK_TAGS.has(t)))).map((e) => posClass(e.p)));
      other.delete(posClass(s.pos));
      return { ...base, r, ...(other.size ? { o: [...other].join(' ') } : {}), e: entryOf(r) ?? { note: 'No etymology is recorded for this meaning in Wiktionary.', kind: 'note' } };
    });
    if (process.env.P3_DEBUG === w) console.log("DEBUG", w, JSON.stringify(list.map((x) => x.r && { kind: x.r.kind, hops: x.r.hops.length, stop: x.r.stoppedBy, key: x.r.group, sp: x.r.spelling, text: (x.r.text || "").slice(0, 80) })));
    reasons[w] = list.find((x) => x.r)?.r ?? null;
    // (one meaning that is a form of another word, are = a form of be: the word is looked up as that word)
    if (list.length === 1 && list[0].via) { lemmas[w] = list[0].via; LEMMA_POS[w] = posClass(list[0].pos); delete raw[w]; continue; }
    if (list.length === 1) raw[w] = list[0].e;
    else SENSE_LIST[w] = list;
    continue;
  }
  if (lemmas[w] && !ownIrreg(w) && OVERRIDES[w] === undefined) continue;
  if (ABBR_NOTE[w]) { raw[w] = { note: ABBR_NOTE[w], kind: 'note' }; reasons[w] = { kind: 'note', note: ABBR_NOTE[w], hops: [] }; continue; }
  const r = VIA[w] ? resolveSpellingOwn(VIA[w], VIA_POS[w] || null) : resolveSpelling(w);
  // Phase 3 item 8: a word read as a capitalised spelling whose every meaning is a personal name (given name,
  // surname, nickname) gets no journey: shown as a name and left out of the shares. Places, months, days and
  // peoples keep their own recorded etymology.
  // (review A4: also where a slang lowercase entry was read, mary "an effeminate man": the capitalised name decides)
  if (r && ((r.spelling && r.spelling !== w && personalOnly(r.spelling, w)) || (/^[a-z]+$/.test(w) && (!r.spelling || r.spelling === w) && byWord.has(cap(w)) && personalOnly(cap(w), w)) || NAME_HAND.names[w]) && OVERRIDES[w] === undefined) {
    raw[w] = { note: `${r.spelling && r.spelling !== w ? r.spelling : cap(w)} is a personal name: it has no journey of its own here.`, kind: "name" };
    reasons[w] = { kind: 'note', hops: [], names: true };
    NAME_RULE.push(w);
    continue;
  }
  reasons[w] = r;
  raw[w] = entryOf(r);
}
writeFileSync('data/raw/p3/names-by-rule.txt', NAME_RULE.join('\n') + '\n');
console.log(`Personal names by rule (item 8): ${NAME_RULE.length} -> data/raw/p3/names-by-rule.txt`);
// gap-fill (MediaWiki API results for "ultimately" jumps): replace the elided step with the filled steps
for (const [w, fill] of Object.entries(GAPFILL)) {
  const chain = raw[w];
  if (!Array.isArray(chain) || !Array.isArray(fill.insert)) continue;
  const i = chain.findIndex((h) => h[0] === fill.after);
  if (i < 0 || !chain[i + 1] || !String(chain[i + 1][2]).includes('~')) continue;
  const next = chain[i + 1];
  const filled = [...chain.slice(0, i + 1), ...fill.insert, [next[0], next[1], String(next[2]).replace('~', ''), ...next.slice(3)], ...chain.slice(i + 2)];
  raw[w] = filled;
}

// ---------- golden check before overrides ----------
function matchesGolden(hops, expected) {
  let i = 0;
  for (const h of hops) if (i < expected.length && expected[i].split('|').includes(h[0])) i++;
  return i === expected.length;
}
let goldenPassRaw = 0;
const goldenFails = [];
for (const [w, exp] of Object.entries(GOLDEN)) {
  const hops = Array.isArray(raw[w]) ? raw[w] : [];
  if (matchesGolden(hops, exp)) goldenPassRaw++;
  else goldenFails.push(`${w}: expected ${exp.join(' > ')} | got ${hops.map((h) => h[0]).join(' > ') || '(none)'}`);
}

// ---------- assemble (overrides win) ----------
const out = {};
for (const w of shipWords) {
  if (OVERRIDES[w] !== undefined && !SENSE_LIST[w]) { out[w] = OVERRIDES[w]; continue; }
  if (lemmas[w] && !ownIrreg(w)) continue;
  if (lemmas[w] && ownIrreg(w) && !Array.isArray(raw[w])) continue;
  if (raw[w] !== undefined) out[w] = raw[w];
}
// overrides next to what the automatic rules give (for reviewing the hand list; git-ignored folder)
writeFileSync('data/raw/overrides-vs-auto.json', JSON.stringify(Object.keys(OVERRIDES).map((w) => ({ word: w, override: OVERRIDES[w], auto: raw[w] ?? null, text: (reasons[w]?.text ?? '').slice(0, 900) })), null, 0));
// every listed word gets an entry or a lemma; record the rest
const stillMissing = [];
for (const w of shipWords) {
  if (out[w] !== undefined || lemmas[w] || SENSE_LIST[w]) continue;
  out[w] = { note: 'This word has no entry in our copy of Wiktionary.', kind: 'note' };
  stillMissing.push(w);
}

// ---------- Phase 2 review fix 2: notes that name one base word carry that word's journey ----------
// "Clipping of photograph", "Abbreviation of electronic mail", "Formed in English from week + end": the
// word gets champ's treatment, a first English step to the base word (with the note as its explanation),
// then the base word's own journey. Names, initialisms and notes without a base stay notes.
const NOTE_FUNCTION = new Set('a an the of to in on at by for with from and or not us it is be have has do'.split(' '));
const NOTE_SKIP = /among other uses|No etymology|no entry|not yet placed|Initialism|Roman numeral|\bname\b|surname|Coined by|plural article|Uncertain;|presumably|Standalone use|used as a noun|Written form|reduction|Rebracketing|Named after/i;
function noteBases(note, word) {
  const cands = [];
  const addPhrase = (t) => {
    // an initialism: the phrase's initials spell the word (ufc = Ultimate Fighting Championship)
    const initials = t.split(/\s+/).filter((x) => x && !NOTE_FUNCTION.has(x.toLowerCase())).map((x) => x[0]).join('').toLowerCase();
    if (initials.length > 1 && initials === word.replace(/[^a-z]/g, '')) return;
    for (const alt of t.split(/\s*\/\s*|\s+or\s+/)) {
      const ws = alt.trim().replace(/[.,;:]+$/, '').split(/\s+/).filter(Boolean);
      if (!ws.length || ws.length > 3) continue;
      if (ws.length === 1) { cands.push(ws[0]); continue; }
      // a phrase: its last content word first (electronic mail -> mail), then the others
      const content = ws.filter((x) => !NOTE_FUNCTION.has(x.toLowerCase()));
      cands.push(...content.reverse());
    }
  };
  let m;
  if ((m = note.match(/^(?:Clipping|Short|Shortened|Shortening|Abbreviation|Back-formation|Contraction)\s+(?:of|for|from)\s+([^.;(,]+?)(?:\s+and\b|\s*[.;(,]|$)/i))) addPhrase(m[1]);
  else if ((m = note.match(/^(?:Formed in English from|From)\s+([\p{L}'-]+(?:\s*\+\s*-?[\p{L}'-]+-?)+)/u))) {
    const parts = m[1].split(/\s*\+\s*/);
    if (parts.some((p) => !/^-?[a-z][a-z'-]*-?$/i.test(p))) return []; // only plain English parts (not "wines + þorp")
    const words = parts.filter((p) => !/^-|-$/.test(p));
    if (parts.length === 2 && /^-/.test(parts[1]) && words.length === 1) cands.push(words[0]); // awe + -some: the word
    else {
      // the head of a compound is its last part (week + end -> end). A part that has a combining-form entry
      // (photo-, -graph, tele-) is looked up as that entry only, never as a lookalike word (graph, the chart)
      // combining forms only when the compound is built from one (photo-, tele-), else plain words (week + end)
      const combining = /-$/.test(parts[0]) || byWord.has(parts[0].replace(/-$/, '') + '-');
      [...parts].reverse().forEach((p, k) => {
        const bare = p.replace(/^-|-$/g, '');
        const affix = k === 0 ? '-' + bare : bare + '-';
        cands.push(combining && byWord.has(affix) ? affix : bare);
      });
    }
  } else if ((m = note.match(/(?:Alternative form|older form|later form|variant) of\s+([\p{L}'-]+)/iu)) || (m = note.match(/^From the older form\s+([\p{L}'-]+)/iu))) {
    cands.push(m[1]);
    const see = note.match(/\bsee\s+([\p{L}'-]+)\.?$/iu);
    if (see) cands.push(see[1]);
  } else if ((m = note.match(/\bsee\s+([\p{L}'-]+)\.?$/iu))) cands.push(m[1]);
  else if ((m = note.match(/^From\s+([\p{L}'-]+)\.$/u))) cands.push(m[1]);
  // a capitalised base is a proper noun (Suter, Japan, Missus): not followed
  const ok = [];
  for (const c of cands) {
    if (/^\p{Lu}/u.test(c)) continue;
    const lc = c.toLowerCase();
    if (lc.replace(/^-|-$/g, '') === word) break; // the head is the word itself: plane < airplane < air + plane
    if (lc.length > 1) ok.push(lc);
  }
  return [...new Set(ok)];
}
/** The base word's own chain (shipped data first, then any Wiktionary entry), following its own note once more. */
function baseChain(c, seen, depth) {
  if (seen.has(c) || depth > 2) return null;
  seen.add(c);
  const tries = [c];
  // ensurance -> ensure, politicking -> politic: plain English endings, when the word itself has no chain
  for (const [suf, add] of [['ance', ''], ['ance', 'e'], ['ence', ''], ['ence', 'e'], ['ment', ''], ['ing', ''], ['ing', 'e'], ['king', '']])
    if (c.endsWith(suf) && c.length > suf.length + 2) tries.push(c.slice(0, -suf.length) + add);
  for (const t of tries) {
    const v = out[t] !== undefined ? out[t] : lemmas[t] && out[lemmas[t]] !== undefined ? out[lemmas[t]] : null;
    if (Array.isArray(v) && v.length) return { form: t, hops: v };
    const r = v === null ? resolveSpelling(t, 1) : null;
    if (r && r.hops.length) return { form: t, hops: r.hops.map(toHop) };
    const note = v && typeof v === 'object' && !Array.isArray(v) ? v.note : r && r.note;
    if (note && !NOTE_SKIP.test(note)) {
      for (const b of noteBases(note, t)) {
        if (seen.has(b.replace(/^-|-$/g, ''))) break; // back to a word already on the path: stop, do not take the other part
        const keep = CLIP_NOTE.test(note) && !/[\s-]/.test(b) ? clipKeep(t, b) : null;
        if (keep) return { form: c, hops: [['en', b, 'root', lowerFirst(note)], ['en', keep.form, 'root', keepGloss(t, keep.form, b)], ...keep.hops.filter((h) => h.rel !== 'root').map(toHop)] };
        const sub = baseChain(b, seen, depth + 1);
        if (sub) return { form: c, hops: [['en', sub.form, 'root', lowerFirst(note)], ...sub.hops.filter((h) => !String(h[2]).startsWith('root'))] };
      }
    }
  }
  return null;
}
const CLIP_NOTE = /^(?:Clipping|Short|Shortened|Shortening|Abbreviation|Contraction)\s+(?:of|for|from)\b/i;
const lowerFirst = (s) =>(s[0].toLowerCase() + s.slice(1)).replace(/\.$/, '');
const noteFollowed = [];
/** A note that names one base word becomes a journey through that word (returns the entry unchanged otherwise). */
function followNote(w, v) {
  if (!v || Array.isArray(v) || typeof v !== 'object' || v.kind !== 'note') return v;
  if (NOTE_SKIP.test(v.note) || !/[aeiouy]/.test(w) || w.length < 2) return v; // mr, dr, tv: initialisms stay notes
  for (const b of noteBases(v.note, w)) {
    // a clipping follows the part it keeps (photo < photo- of photograph), not the compound's head
    const keep = CLIP_NOTE.test(v.note) && !/[\s-]/.test(b) ? clipKeep(w, b) : null;
    if (keep) {
      noteFollowed.push(`${w} -> ${b} -> ${keep.form}`);
      return [['en', b, 'root', lowerFirst(v.note)], ['en', keep.form, 'root', keepGloss(w, keep.form, b)], ...keep.hops.filter((h) => h.rel !== 'root').map(toHop)];
    }
    const sub = baseChain(b, new Set([w]), 0);
    if (!sub) continue;
    const first = [['en', b, 'root', lowerFirst(v.note)]];
    if (sub.form !== b) first.push(['en', sub.form, 'root', `${b} is ${sub.form} with an English ending`]);
    noteFollowed.push(`${w} -> ${b}`);
    return [...first, ...sub.hops.filter((h) => !String(h[2]).startsWith('root') || h === sub.hops[0])];
  }
  return v;
}
for (const w of shipWords) if (out[w] !== undefined) out[w] = followNote(w, out[w]);
const CHAIN_TEXT = new WeakMap(); // chain array -> the etymology text it was read from (for the validity checks)
// Phase 3: words with several everyday senses ship them all: { s: [{ l: label, p: pos, e: entry | v: base, c: 1 }] }
// Phase 3: an override on a word with several decided meanings replaces the meaning whose chain shares the most
// forms (same language and spelling) with it after the first step (bank: the hand chain through Old English *banca is the river bank); one that
// matches no meaning keeps the word to the override alone, as before (logged)
const bareForm = (f) => String(f).toLowerCase().replace(/^\*/, '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const OVERRIDE_INTO = [];
for (const [w, list] of Object.entries(SENSE_LIST)) {
  if (OVERRIDES[w] === undefined) continue;
  const o = OVERRIDES[w];
  const of = new Set(Array.isArray(o) ? o.slice(1).map((h) => h[0] + ":" + bareForm(h[1])) : []);
  let best = -1, bestN = 0;
  // older steps count double; the first step (often shared by homographs: Middle English bank) only breaks a tie
  const o0 = Array.isArray(o) && o[0] ? o[0][0] + ':' + bareForm(o[0][1]) : '';
  list.forEach((x, i) => { const n = Array.isArray(x.e) && x.e.length ? 2 * x.e.slice(1).filter((h) => of.has(h[0] + ':' + bareForm(h[1]))).length + (x.e[0][0] + ':' + bareForm(x.e[0][1]) === o0 ? 1 : 0) : 0; if (n > bestN) { best = i; bestN = n; } });
  if (FIXES_P3[w] && FIXES_P3[w].sense) best = FIXES_P3[w].sense - 1; // a reviewed fix names its meaning
  if (best < 0) { delete SENSE_LIST[w]; out[w] = followNote(w, o); OVERRIDE_INTO.push(`${w}: override kept alone (matches no meaning)`); continue; }
  list[best] = { ...list[best], e: o, r: null };
  OVERRIDE_INTO.push(`${w}: override is meaning ${best + 1} of ${list.length} (${list[best].label})`);
}
writeFileSync('data/raw/p3/overrides-into-senses.txt', OVERRIDE_INTO.join('\n') + '\n');
// Round 2 R4: each meaning's own line before any rule continued it (only lines the entries themselves agree on
// are drawn as one; a line copied from another word by a rule never makes two meanings "the same")
const OWN_LINE = new WeakMap(); // shipped meaning object -> its line as the entry gave it
for (const [w, list] of Object.entries(SENSE_LIST)) {
  out[w] = { s: list.map((x) => { const e = x.via ? null : followNote(w, x.e); const ownLine = Array.isArray(e) ? e.map((h) => h[0] + ':' + bareForm(h[1])).join(' < ') : null; if (Array.isArray(e) && x.r) CHAIN_TEXT.set(e, x.r.raw ?? x.r.text ?? ''); const so = { l: x.label, p: x.pos, ...(x.via ? { v: x.via } : { e }), ...(x.cap ? { c: 1 } : {}), ...(x.o ? { o: x.o } : {}) }; if (ownLine) OWN_LINE.set(so, ownLine); return so; }) };
}
// a fixed chain that ends in an English word (wooden: wood + -en) continues with that word's own history;
// "append" names the word whose history follows a Middle English step (past: passed, then pass)
{
  const prim = (v) => (Array.isArray(v) ? v : v && Array.isArray(v.s) && Array.isArray(v.s[0]?.e) ? v.s[0].e : null);
  for (const [w, f] of Object.entries(FIXES_P3)) {
    if (!f.chain || !Array.isArray(out[w])) continue;
    const last = out[w][out[w].length - 1];
    const base = f.append || (last[0] === 'en' && String(last[2]).startsWith('root') ? last[1].toLowerCase() : null);
    const tail = base && base !== w ? prim(out[base] ?? (lemmas[base] ? out[lemmas[base]] : undefined)) : null;
    if (tail) out[w] = [...out[w], ...tail.filter((h) => !(h[0] === 'en' && h[1].toLowerCase() === base))];
  }
}
// two meanings of one word whose chains agree step for step, where one stops early (cold the adjective stops at
// Old English cald, cold the noun goes on to PIE): the shorter one continues as the longer one does
{
  const same = (a, b) => a[0] === b[0] && bareForm(a[1]) === bareForm(b[1]);
  const EXT = [];
  for (const [w, v] of Object.entries(out)) {
    if (!v || !Array.isArray(v.s)) continue;
    for (const x of v.s) for (const y of v.s) {
      if (x === y || !Array.isArray(x.e) || !Array.isArray(y.e) || x.e.length < 2 || y.e.length <= x.e.length) continue;
      if (x.e.every((h, i) => same(h, y.e[i]))) { x.e = [...x.e, ...y.e.slice(x.e.length)]; EXT.push(w + ': ' + x.l + ' continues as ' + y.l); }
    }
  }
  writeFileSync('data/raw/p3/senses-extended.txt', EXT.join('\n') + '\n');
  console.log('Meanings continued from a longer twin: ' + EXT.length);
}
// Phase 3 review round 1, item A1: histories that stop early continue by rule (scripts/p3/lib/continue.mjs):
// the same form in another chain, a sister meaning, the entry's own text going on, a named source form, the
// English base word, the head of a compound, a fuller second source. Log: data/raw/p3/continued.txt
// Phase 3 review round 1, item A2: a calque step never replaces a word's own history and never sets its colour.
// (1) a step the entry glosses as "(calque)" is a model, not a source (zero: Arabic ṣifr, a calque of Sanskrit
// śūnya: zero is an Arabic word); (2) a meaning whose only steps are models (please, the polite word, "modelled
// on French s'il vous plaît") shows its sister meaning's history with the model named on the first step.
{
  const CALQ = [];
  for (const [w, v] of Object.entries(out)) {
    for (const ch of chainsOfAny(v)) for (const h of ch) if (/\bcalque\b/i.test(String(h[3] ?? '')) && !String(h[2]).startsWith('cal')) { h[2] = 'cal' + String(h[2]).replace(/^(?:inh|bor|root)/, ''); h[3] = String(h[3]).replace(/\s*\(calque\)/i, ''); CALQ.push(`${w}: ${h[0]} ${h[1]} is a model (calque)`); }
    if (v && Array.isArray(v.s)) for (const s of v.s) {
      if (!Array.isArray(s.e) || !s.e.length || !s.e.every((h) => String(h[2]).startsWith('cal'))) continue;
      const sis = v.s.filter((x) => x !== s && Array.isArray(x.e) && x.e.some((h) => !String(h[2]).startsWith('cal'))).sort((a, b) => b.e.length - a.e.length)[0];
      if (!sis) continue;
      const model = `modelled on ${s.e.map((h) => `${LANGS[h[0]]?.name || h[0]} ${h[1]}`).join(', ')}`;
      let e = sis.e.map((h) => [...h]);
      // (Milestone 1: where the entry says the meaning is "Short for <a phrase with the word in it>", that phrase is
      // the first step, so the sister meaning's line is shown as what the entry says it is: please < "if you
      // please" < the verb's history; not the verb's line passed off as the polite word's own)
      const sf = String(CHAIN_TEXT.get(s.e) ?? '').match(/\bShort for ((?:[a-z']+ ){1,4}[a-z']+)\b/);
      if (sf && sf[1].split(' ').includes(w)) e = [['en', sf[1], 'root', `short for “${sf[1]}”`], ...e];
      while (e[0].length < 7) e[0].push(null);
      e[0][6] = model;
      s.e = e;
      CALQ.push(`${w}: "${s.l}" was only a model; now the history of "${sis.l}", ${model}`);
    }
  }
  writeFileSync('data/raw/p3/calques.txt', CALQ.join('\n') + '\n');
  console.log('Calque steps made models / model-only meanings given a history (A2): ' + CALQ.length);
}
{
  const langNames = nameToCode.byLength.filter(([n, c]) => LANGS[c] && /^[A-Z]/.test(n));
  // (round 2: also the base word's text a chain was taken from, reasons[w].sub, as the chain check reads it)
  const textOf = (w, ch) => [CHAIN_TEXT.get(ch) ?? '', reasons[w]?.raw ?? reasons[w]?.text ?? '', reasons[w]?.sub?.raw ?? '', reasons[lemmas[w]]?.text ?? ''].join(' ');
  const isAncestor = (a, of) => { for (let c = LANGS[of]?.parent, k = 0; c && k < 8; c = LANGS[c]?.parent, k++) if (c === a) return true; return false; };
  const { log, cutLog } = continueChains(out, {
    langs: LANGS, lemmas, langNames, textOf, isAncestor,
    rank: (w) => RANK.get(w) ?? 1e9,
    isWord: (w) => out[w] !== undefined || lemmas[w] !== undefined,
    // the steps taken from another word are checked against that word's text as well
    onSet: (w, oldCh, newCh, owner, srcCh, ownN = 0) => ((srcCh || owner || APPENDED.has(stepsKey(oldCh))) ? APPENDED.set(stepsKey(newCh), Math.min(APPENDED.get(stepsKey(oldCh)) ?? Infinity, srcCh || owner ? oldCh.length + ownN : Infinity)) : null, CHAIN_TEXT.set(newCh, [textOf(w, oldCh), srcCh ? CHAIN_TEXT.get(srcCh) ?? '' : '', owner ? (reasons[owner]?.raw ?? reasons[owner]?.text ?? '') + ' ' + (reasons[lemmas[owner]]?.raw ?? '') + ' ' + (chainsOfAny(out[owner]).map((c) => CHAIN_TEXT.get(c) ?? '').join(' ')) : ''].join(' '))),
  });
  writeFileSync('data/raw/p3/continued.txt', log.join('\n') + '\n');
  console.log('Histories continued by rule (A1): ' + log.length);
  // Milestone 1: continuation steps the word's own entry text does not name are not drawn (stopping early beats being wrong)
  writeFileSync('data/raw/p3/continued-cut.txt', cutLog.join('\n') + '\n');
  console.log('Continuations cut or shortened because the entry text does not name the step: ' + cutLog.length);
}
/** Every chain in an entry (a multi-sense entry has one per sense). */
const chainsOf = (v) => (Array.isArray(v) ? [v] : v && typeof v === 'object' && Array.isArray(v.s) ? v.s.filter((s) => Array.isArray(s.e)).map((s) => s.e) : []);
/** The entry a word shows by default (the first sense of a multi-sense entry, following a base word once). */
const primaryOf = (v) => {
  if (!v || typeof v !== 'object' || !Array.isArray(v.s)) return v;
  const s0 = v.s[0];
  if (s0.e !== undefined) return s0.e;
  const b = out[s0.v] !== undefined ? out[s0.v] : out[lemmas[s0.v]];
  return b && Array.isArray(b.s) ? b.s[0].e : b;
};
console.log(`Notes that name a base word, now following it: ${noteFollowed.length}`);
writeFileSync('data/raw/notes-followed.txt', noteFollowed.join('\n') + '\n');

// language codes used; unknown codes reported (must be added to data/languages.json)
const used = new Set(['en']);
const missingCodes = new Map();
for (const [w, v] of Object.entries(out)) for (const ch of chainsOf(v)) for (const h of ch) {
  if (LANGS[h[0]]) used.add(h[0]);
  else missingCodes.set(h[0], (missingCodes.get(h[0]) || []).concat(w));
}
if (missingCodes.size) {
  // a hop in a language we cannot place is dropped (and reported); the curated table must grow to fix it
  const fixChain = (v) => { const kept = v.filter((h) => LANGS[h[0]]); return kept.length === v.length ? v : kept.length ? kept : { note: 'Its recorded source language is not yet placed on our map.', kind: 'note' }; };
  for (const [w, v] of Object.entries(out)) {
    if (Array.isArray(v)) out[w] = fixChain(v);
    else if (v && Array.isArray(v.s)) for (const x of v.s) if (Array.isArray(x.e)) x.e = fixChain(x.e);
  }
}

// ---------- automatic flags (P2.3 item 3) ----------
const GERMANIC_LINE = new Set(['ang', 'gmw-pro', 'gem-pro', 'non', 'odt', 'osx', 'goh', 'gmh', 'ofs', 'dum', 'gml', 'frk', 'got', 'gmq-pro', 'gmq-oda', 'gmq-osw']);
const isRomanceOrClassical = (c) => LANGS[c] && (LANGS[c].family === 'italic' || LANGS[c].family === 'hellenic' || c === 'grc' || c.startsWith('la'));
function flagsFor(w, v) {
  const f = [];
  if (!Array.isArray(v)) return f;
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1][0], b = v[i][0];
    // a calque (Frīġedæġ modelled on diēs Veneris) is a model, not a parent: never a braid
    if (GERMANIC_LINE.has(a) && isRomanceOrClassical(b) && !shapeLoan(v[i - 1], v[i]) && !String(v[i][2]).startsWith('cal')) f.push('a:germanic-then-romance');
  }
  const pie = v.findIndex((h) => h[0] === 'ine-pro');
  if (pie >= 0 && pie < v.length - 1) f.push('b:after-pie');
  for (let i = 0; i < v.length; i++) {
    const prev = i ? LANGS[v[i - 1][0]] : LANGS.en;
    const L = LANGS[v[i][0]];
    const isProto = L?.recon && /^Proto-/.test(L.name);
    if (prev && !prev.recon && prev.from >= 500 && isProto && !String(v[i][2]).includes('~') && v[i][2] !== 'root') {
      // a direct parent or grandparent is not a jump
      let c = i ? LANGS[v[i - 1][0]]?.parent : LANGS.en.parent, near = false;
      for (let k = 0; c && k < 2; k++) { if (c === v[i][0]) near = true; c = LANGS[c]?.parent; }
      if (!near) f.push('c:unmarked-jump');
    }
  }
  if (v.some((h) => /\([^)]*\p{L}{2,}[^)]*\)/u.test(h[1]) && h[2] !== 'root')) f.push('d:words-in-brackets');
  return f;
}
// Phase 3: an explicit borrowing (rel bor) whose Germanic form keeps the Latin word's shape (radish rǣdiċ <
// radix, cymbal cimbal < cymbalum) is a real early loan, not a braid; only other Germanic-then-Latin steps are flagged
const foldS = (s) => String(s).normalize('NFD').replace(/\p{M}+/gu, '').replace(/æ/g, 'ae').toLowerCase().replace(/[^a-z]/g, '').replace(/[ck]/g, 'k').replace(/[vfbp]/g, 'b').replace(/y/g, 'i');
function editD(a, c) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= c.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= c.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === c[j - 1] ? 0 : 1)); return d[a.length][c.length]; }
const shapeLoan = (g, l) => String(l[2]).startsWith('bor') && foldS(g[1]).length > 1 && editD(foldS(g[1]).slice(0, 6), foldS(l[1]).slice(0, 6)) <= 3;
const aSigs = (v) => v.slice(1).map((h, i) => (GERMANIC_LINE.has(v[i][0]) && isRomanceOrClassical(h[0]) ? v[i][0] + ':' + v[i][1] + '>' + h[0] + ':' + h[1] : null)).filter(Boolean);
const WL_A_SIG = new Set();
for (const [ww, x] of Object.entries(WHITELIST)) if (x?.flags?.includes('a') && out[ww]) for (const c of chainsOf(out[ww])) for (const s of aSigs(c)) WL_A_SIG.add(s);
const flagCounts = { a: [0, 0], b: [0, 0], c: [0, 0], d: [0, 0] };
const flagged = [];
const top3k = new Set(WORDS.slice(0, 3000));
for (const [w, v] of Object.entries(out)) {
  // a word built on a whitelisted base (serviceman < service) shares the base's reason
  const wl = WHITELIST[w] || (Array.isArray(v) && v[0]?.[2] === 'root' ? WHITELIST[String(v[0][1]).toLowerCase()] : null);
  // Phase 3: a chain that carries a whitelisted word's reviewed Germanic-then-Latin step (cells, rosy and
  // afternoon carry cell, rose and noon's Old English loan from Latin) shares that word's reason
  const fl = [...new Set(chainsOf(v).flatMap((c) => flagsFor(w, c).filter((f) => !(f.startsWith('a:') && aSigs(c).every((s) => WL_A_SIG.has(s))))))].filter((f) => !(wl && wl.flags?.includes(f.split(':')[0])));
  for (const f of fl) { const k = f[0]; flagCounts[k][0]++; if (top3k.has(w)) flagCounts[k][1]++; }
  if (fl.length) flagged.push([w, fl, v]);
}

// ---------- Phase 3 item 6: repairs by rule before the checks ----------
// 1. a form is one spelling: a list keeps its first item (Latin relēgātiō, relēgātiōnis -> relēgātiō);
//    Egyptian hieroglyph codes (bꜣjrb-bA-A-y:r*Z1-P1) keep the transliteration only
// 2. an "inherited" step to a language that is not an ancestor (Middle English < Anglo-Norman) is a borrowing
// 3. an "inherited" step forward in time (Old English < Middle English) ends the chain there: the steps after
//    it are another word's history pulled in by mistake
const repairs = { form: 0, relabel: 0, cut: 0 };
for (const [w, v] of Object.entries(out)) {
  if (OVERRIDES[w] !== undefined) continue;
  for (const ch of chainsOf(v)) {
    let prev = 'en';
    for (let i = 0; i < ch.length; i++) {
      const h = ch[i];
      let f = String(h[1]);
      if (/,\s*\S/.test(f)) { f = f.split(/\s*,\s*/)[0]; }
      if (h[0] === 'egy' && /[A-Z]\d|[:*]/.test(f)) {
        // the longest start of the transliteration that the entry's own text shows (bꜣjrb-bA-A-y:r*Z1 -> bꜣjr)
        const raw = String(reasons[w]?.raw || '');
        const p = f.split(/[:*]/)[0].split('-')[0];
        let k = p.length;
        while (k > 1 && !raw.includes(p.slice(0, k))) k--;
        f = p.slice(0, k);
      }
      if (f !== h[1]) { h[1] = f; repairs.form++; }
      const rel = String(h[2]);
      if (rel.startsWith('root')) { prev = 'en'; continue; }
      if (rel.startsWith('inh') && !rel.includes('~') && prev !== 'en' && LANGS[h[0]] && !inheritOk(prev, h[0], LANGS)) {
        if (isDescendant(prev, h[0], LANGS)) { ch.length = i; repairs.cut++; break; }
        h[2] = 'bor' + rel.slice(3); repairs.relabel++;
      }
      prev = h[0];
    }
  }
}
// 4. "from A and B" / "from A or B" (cherry, part, peace, sure): the chain follows the first branch; the second
//    is named on that step (7th field "also": "and Old French part", "or Old Norse *fukka"), shown in the card
const LANG_NAMES = nameToCode.byLength.map(([n]) => n).filter((n) => /^[A-Z]/.test(n) && n.length > 3);
const LN = LANG_NAMES.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const BRAID = new RegExp(`\\b(${LN}) (\\*?[^\\s,;()“”]+)(?: \\([^)]*\\))?(?: \\([^)]*\\))?,? (and|or) (?:from )?(?:the )?(${LN}) (\\*?[^\\s,;.()“”]+)`, 'u');
const foldF = (s) => String(s).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/^\*/, '');
repairs.braid = 0;
for (const [w, v] of Object.entries(out)) {
  if (OVERRIDES[w] !== undefined) continue;
  for (const ch of chainsOf(v)) {
    const text = (CHAIN_TEXT.has(ch) ? CHAIN_TEXT.get(ch) : ch === v ? reasons[w]?.text ?? '' : '').split('\n')[0].slice(0, 400);
    const m = text.match(BRAID);
    if (!m) continue;
    const [, l1, f1, conj, l2, f2] = m;
    if (l1 === l2 && foldF(f1) === foldF(f2)) continue;
    const c1 = nameToCodeMap.get(l1);
    const at = ch.findIndex((h) => h[0] === c1 && foldF(h[1]) === foldF(f1));
    if (at < 0) continue;
    // the second branch is not already a later step of the chain
    if (ch.some((h) => foldF(h[1]) === foldF(f2) && h[0] === nameToCodeMap.get(l2))) continue;
    const h = ch[at];
    while (h.length < 6) h.push(null);
    h[6] = `${conj} ${l2} ${f2.replace(/[.,;:]+$/, '')}`;
    repairs.braid++;
  }
}
// 5. Phase 3 item 9: uncertainty carries back in time (if a step is only "perhaps", every older step behind it
//    is too), and the curated list data/disputed.json marks steps stated flatly that are disputed (sugar's PIE)
const DISPUTED = strip(readJson('data/disputed.json'));
repairs.disputed = 0;
repairs.carried = 0;
const mark = (h) => { if (String(h[2]).includes('?')) return false; h[2] = String(h[2]) + '?'; return true; };
for (const [w, v] of Object.entries(out)) {
  for (const ch of chainsOf(v)) {
    const d = DISPUTED[w];
    if (d) {
      const at = ch.findIndex((h) => h[0] === d.from && !String(h[2]).startsWith('root'));
      if (at >= 0) { for (let i = at; i < ch.length; i++) if (mark(ch[i])) repairs.disputed++; }
    }
    let unsure = false;
    for (const h of ch) {
      if (String(h[2]).startsWith('root')) { unsure = false; continue; } // a base word's own history starts afresh
      if (unsure && mark(h)) repairs.carried++;
      if (String(h[2]).includes('?')) unsure = true;
    }
  }
}
for (const w of Object.keys(DISPUTED)) if (!out[w]) console.warn(`data/disputed.json: ${w} is not shipped`);
console.log('Chain repairs by rule:', JSON.stringify(repairs));

// ---------- Phase 3 item 6: chain validity checks (scripts/lib/validate-chain.mjs) ----------
const CHECK_WL = WHITELIST_CHECKS;
const checkRows = [];
// a chain shown for several words (ya and you; gods and god) was read from one of their entries: its text
// check uses the texts of every word that shows that chain
const textsOfChain = new Map();
// the same steps, whatever uncertainty marks were added for one word (take is in data/disputed.json, tekken is not)
const chainKey = (ch) => JSON.stringify(ch.map((h) => [h[0], h[1], String(h[2]).replace(/[?~]/g, '')]));
for (const [w, v] of Object.entries(out)) for (const ch of chainsOf(v)) {
  const k = chainKey(ch);
  // a variant (Renard = Reynard) shows its target's chain: the target's text counts too
  const t = CHAIN_TEXT.has(ch) ? CHAIN_TEXT.get(ch) : ch === v ? [reasons[w]?.raw ?? reasons[w]?.text ?? '', reasons[w]?.sub?.raw ?? ''].join(' ') : '';
  if (t) textsOfChain.set(k, (textsOfChain.get(k) || '') + ' ' + t);
}
for (const [w, v] of Object.entries(out)) {
  if (OVERRIDES[w] !== undefined) continue; // hand-checked chains
  for (const ch of chainsOf(v)) {
    const text = textsOfChain.get(chainKey(ch)) || '';
    let fl = validateChain(w, ch, GAPFILL[w] ? '' : text, LANGS);
    const wl = CHECK_WL[w];
    fl = fl.filter((f) => !(wl && wl.checks.includes(f.check)));
    // steps copied from another word's history (Phase 3 review A1) are checked against that word's entry
    const ai = APPENDED.get(stepsKey(ch));
    if (ai !== undefined) fl = fl.filter((f) => !(f.check === 'text' && f.at >= ai));
    for (const f of fl) checkRows.push({ word: w, rank: (RANK.get(w) ?? -2) + 1, ...f, chain: ch.map((h) => h[0] + ':' + h[1] + '(' + h[2] + ')').join(' < ') });
  }
}
checkRows.sort((a, b) => (a.rank < 1 ? 1e9 : a.rank) - (b.rank < 1 ? 1e9 : b.rank));
writeFileSync('data/chain-checks.json', JSON.stringify(checkRows, null, 1));
const checkCounts = {};
for (const r of checkRows) checkCounts[r.check] = (checkCounts[r.check] || 0) + 1;
console.log(`Chain checks (validate-chain.mjs): ${checkRows.length} problems not whitelisted ${JSON.stringify(checkCounts)} -> data/chain-checks.json`);
if (checkRows.length) { console.error('Chain checks failed: fix the chain by rule, or whitelist it with a reason in data/check-whitelist.json (see data/chain-checks.json)'); process.exitCode = 1; }

// ---------- coverage ----------
const CONTRACT = { "n't": 'not', "'re": 'are', "'m": 'am', "'ll": 'will', "'ve": 'have', "'d": 'would', "'s": 'is' };
const SPECIAL = { "won't": ['will', 'not'], "can't": ['can', 'not'], "ain't": ['am', 'not'], "shan't": ['shall', 'not'] };
function splitContraction(w) {
  if (SPECIAL[w]) return SPECIAL[w];
  for (const [suf, full] of Object.entries(CONTRACT)) if (w.endsWith(suf) && w.length > suf.length) return [w.slice(0, -suf.length), full];
  return null;
}
/** What a word resolves to: 'chain' | 'note' | 'unknown' | 'none' */
function statusOf(w) {
  const parts = w.includes("'") ? splitContraction(w) : null;
  if (parts) { const s = parts.map(statusOf); return s.every((x) => x === 'chain') ? 'chain' : s.includes('none') ? 'none' : 'note'; }
  let base = out[w] !== undefined ? w : lemmas[w];
  if (base !== undefined && out[base] === undefined && lemmas[base]) base = lemmas[base];
  const v = base !== undefined ? primaryOf(out[base]) : undefined;
  if (v === undefined) return 'none';
  if (Array.isArray(v)) return v.filter((h) => !String(h[2]).startsWith('root')).length ? 'chain' : 'note';
  if (typeof v === 'string' || v.kind === 'unknown' || v.kind === 'imitative') return 'unknown';
  if (/no entry in our copy|not yet placed/.test(v.note)) return 'none';
  return 'note';
}
const isNameOrAbbr = (w) => { const r = reasons[w] ?? reasons[lemmas[w]]; return !!(r && (r.names || r.abbrs)) || (!byWord.has(w) && byWord.has(w[0].toUpperCase() + w.slice(1))); };
function coverage(n) {
  const ws = WORDS.slice(0, n);
  const st = ws.map((w) => [w, statusOf(w)]);
  const chain = st.filter(([, s]) => s === 'chain').length;
  const note = st.filter(([, s]) => s === 'note').length;
  const unk = st.filter(([, s]) => s === 'unknown').length;
  const none = st.filter(([, s]) => s === 'none');
  const excluded = none.filter(([w]) => isNameOrAbbr(w)).map(([w]) => w);
  const unresolved = none.filter(([w]) => !isNameOrAbbr(w)).map(([w]) => w);
  return { n, chain, note, unknown: unk, none: none.length, excludedNamesAbbr: excluded, unresolved };
}
const cov3k = coverage(3000);
const cov10k = coverage(10000);
const cov30k = coverage(30000);

// Round 2 R4: meanings of one spelling that share one line (love the verb and the noun; talk "to speak" and
// "a talk", whose Middle English noun comes from the verb) are drawn as one line with one neutral label, so a
// pick between them can never show the wrong history. Same line = every step the same, or every step after the
// first, which is in the same language. A form label (past tense of read) gives way to the other label.
{
  const MERGED = [];
  const key = (h) => h[0] + ':' + bareForm(h[1]);
  const FORM_L = /^(past tense|past participle|plural|present tense|present participle|third person|form) (of|tense)\b/i;
  // (the entries' own lines must agree beyond the first step, before any rule continued them: two meanings that
  // only look alike because a rule copied one line onto both are not merged)
  const own = (s) => (OWN_LINE.get(s) ?? '').split(' < ').slice(1).join(' < ');
  const oneLine = (x, y) => Array.isArray(x.e) && Array.isArray(y.e) && x.e.length >= 2 && x.e.length === y.e.length && !x.c && !y.c && !x.v && !y.v
    && x.e[0][0] === y.e[0][0] && x.e.slice(1).every((h, i) => key(h) === key(y.e[i + 1]))
    && own(ORIG.get(x) ?? x) !== '' && own(ORIG.get(x) ?? x) === own(y);
  const ORIG = new Map();
  for (const [w, v] of Object.entries(out)) {
    if (!v || !Array.isArray(v.s) || v.s.length < 2) continue;
    const list = [];
    for (const s of v.s) {
      const twin = list.find((x) => oneLine(x, s));
      if (!twin) { const c = { ...s }; ORIG.set(c, s); list.push(c); continue; }
      if (FORM_L.test(twin.l)) twin.l = s.l;
      else if (!FORM_L.test(s.l)) twin.l = `${twin.l}; ${s.l}`;
      const ps = new Set([...(twin.o ? twin.o.split(' ') : []), ...(s.o ? s.o.split(' ') : []), posClass(s.p)]);
      ps.delete(posClass(twin.p));
      if (ps.size) twin.o = [...ps].join(' ');
      MERGED.push(`${w}: "${s.l}" drawn with "${twin.l.split('; ')[0]}" (one line)`);
    }
    // (all meanings on one line: the word simply has that one history, shown without a meaning label)
    if (list.length < v.s.length) out[w] = list.length === 1 ? list[0].e : { ...v, s: list };
  }
  writeFileSync('data/raw/p3/senses-merged.txt', MERGED.join('\n') + '\n');
  console.log('Meanings drawn as one shared line: ' + MERGED.length);
}

// ---------- write ----------
rmSync('public/data/words', { recursive: true, force: true });
mkdirSync('public/data/words', { recursive: true });
const sizes = [];
const write = (path, obj) => {
  const s = JSON.stringify(obj);
  writeFileSync(path, s);
  sizes.push([path, Buffer.byteLength(s), gzipSync(s, { level: 9 }).length]);
};
for (const [w, v] of Object.entries(out)) for (const ch of chainsOf(v)) for (const h of ch) used.add(h[0]);
const langsOut = {};
for (const c of [...used].filter((c) => LANGS[c]).sort()) {
  const L = LANGS[c];
  langsOut[c] = { name: L.name, lat: L.lat, lon: L.lon, from: L.from, to: L.to, year: L.year, family: L.family, recon: !!L.recon };
}
// Review round 3: nudge apart any two shipped languages closer than MIN_SEP degrees (English stays on London).
{
  const MIN_SEP = 0.7;
  const codes = Object.keys(langsOut);
  const pin = new Set(['en']);
  for (let iter = 0; iter < 200; iter++) {
    let worst = 0;
    for (let i = 0; i < codes.length; i++) {
      for (let j = i + 1; j < codes.length; j++) {
        const a = langsOut[codes[i]], b = langsOut[codes[j]];
        const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
        let dx = (b.lon - a.lon) * k, dy = b.lat - a.lat;
        let d = Math.hypot(dx, dy);
        if (d >= MIN_SEP) continue;
        worst = Math.max(worst, MIN_SEP - d);
        if (d < 1e-6) {
          const ang = ((codes[i].length * 7 + codes[j].length * 13 + i + j) % 360) * (Math.PI / 180);
          dx = Math.cos(ang); dy = Math.sin(ang); d = 1;
        }
        const push = (MIN_SEP - Math.hypot((b.lon - a.lon) * k, b.lat - a.lat)) / 2 + 0.001;
        const ux = dx / d, uy = dy / d;
        const sa = pin.has(codes[i]) ? 0 : pin.has(codes[j]) ? 2 : 1;
        const sb = pin.has(codes[j]) ? 0 : pin.has(codes[i]) ? 2 : 1;
        a.lat -= uy * push * sa; a.lon -= (ux * push * sa) / k;
        b.lat += uy * push * sb; b.lon += (ux * push * sb) / k;
      }
    }
    if (worst < 1e-3) break;
  }
  for (const c of codes) { langsOut[c].lat = Math.round(langsOut[c].lat * 100) / 100; langsOut[c].lon = Math.round(langsOut[c].lon * 100) / 100; }
}
write('public/data/langs.json', langsOut);
// Phase 3 item 3: an inflection whose base has several senses names the part of speech it belongs to
// (drank -> "drink#verb", leaves -> "leaf#noun"); the app then shows the base's sense of that part of speech
let posRouted = 0;
for (const [w, b] of Object.entries(lemmas)) {
  const p = LEMMA_POS[w], v = out[b];
  if (!p || !v || !Array.isArray(v.s)) continue;
  // Round 2 R4: a meaning whose etymology also covers that part of speech counts (fined -> fine "a penalty")
  // (Phase 3 build 3: a past participle, hidden, closed, is always the verb's, even when the base's first meaning is
  // the verb: "the hidden door" must not be read as a noun after "the")
  const participle = p === 'verb' && /(?:ed|en|wn)$/.test(w) && w !== b;
  if ((posClass(v.s[0].p) !== p || participle) && v.s.some((x) => posClass(x.p) === p || (x.o || '').split(' ').includes(p))) { lemmas[w] = b + '#' + p; posRouted++; }
}
console.log(`Inflections routed to a part of speech of a multi-sense base: ${posRouted}`);
write('public/data/lemmas.json', lemmas);
// Phase 2 item 17: forms in rare scripts (cuneiform, Old Persian, Phoenician, Gothic, Old Italic…) carry the
// Latin transliteration the entry's own template gives (its tr= argument), as a sixth field of the hop;
// the app shows it first and the native form only where the device can draw it
const RARE = /[\u{10000}-\u{1FFFF}]/u;
const TRANSLIT = new Map();
for (const list of byWord.values())
  for (const e of list)
    for (const [, a] of e.T || []) {
      const term = a?.['3'] || a?.['4'];
      const tr = typeof a?.tr === 'string' ? a.tr.replace(/<[^>]*>/g, '').trim() : '';
      if (term && tr && RARE.test(term) && !TRANSLIT.has(term)) TRANSLIT.set(term, tr);
    }
// otherwise the text itself: "Sumerian 𒂔 (eden, “plain”)": the first item in the brackets after the form
const rareForms = new Set();
for (const v of Object.values(out)) for (const ch of chainsOf(v)) for (const h of ch) if (RARE.test(h[1]) && !TRANSLIT.has(h[1])) rareForms.add(h[1]);
// Phase 3 visual item 9: forms are matched without hyphens and direction marks (Carthage's 𐤒𐤓𐤕-𐤇𐤃𐤔𐤕), and the
// bracket may start with a determinative and end with a pronunciation: "(^(id₂)idigna /Idigna/)" -> idigna
const bare = (s) => String(s).replace(/[-*\u200B-\u200F\u202A-\u202E\u2060 ]/g, '');
if (rareForms.size) {
  const want = new Map([...rareForms].map((f) => [bare(f), f]));
  const FORM_BRACKET = /(\*?[\u{10000}-\u{1FFFF}][\u{10000}-\u{1FFFF}\u200B-\u200F\u202A-\u202E\u2060 -]*) \(([^()]*(?:\([^()]*\)[^()]*)*)\)/gu;
  for (const list of byWord.values())
    for (const e of list) {
      const x = e.x || '';
      if (!RARE.test(x)) continue;
      for (const m0 of x.matchAll(FORM_BRACKET)) {
        const f = want.get(bare(m0[1]));
        if (!f || TRANSLIT.has(f)) continue;
        const head = m0[2].split(/[,\u201C]/)[0].replace(/\^\([^)]*\)/g, '').replace(/[\u2060\u200B]/g, '');
        const tr = head.replace(/\/[^/]*\//g, '').trim() || head.trim();
        if (tr && !RARE.test(tr) && tr.length < 40) TRANSLIT.set(f, tr);
      }
    }
  // the same form written in another chain with a transliteration (Akkadian = Sumerian spelling of Tigris)
  for (const f of rareForms) if (!TRANSLIT.has(f)) for (const [k, v] of TRANSLIT) if (bare(k) === bare(f)) { TRANSLIT.set(f, v); break; }
}
let translitAdded = 0, translitMissing = 0;
for (const ch of Object.values(out).flatMap(chainsOf)) {
  for (const h of ch) {
    if (!RARE.test(h[1])) continue;
    const tr = (TRANSLIT.get(h[1]) || '').replace(/[⁠​]/g, '').trim();
    if (!tr || tr === '-') { translitMissing++; continue; }
    while (h.length < 5) h.push(null);
    h[5] = tr;
    translitAdded++;
  }
}
console.log(`Rare-script forms: ${translitAdded} with a transliteration, ${translitMissing} without (shown in their own script, or as a plain note where the device cannot draw it)`);
const byLetter = {};
for (const w of Object.keys(out).sort()) {
  const k = /^[a-z]/.test(w) ? w[0] : '_';
  (byLetter[k] ||= {})[w] = out[w];
}
for (const [k, obj] of Object.entries(byLetter)) write(`public/data/words/${k}.json`, obj);

// audit file: top 10,000 words with the chosen etymology's own text and the built chain
{
  const lines = [];
  for (const w of WORDS.slice(0, 10000)) {
    const base = out[w] !== undefined ? w : lemmas[w];
    const r = reasons[base] ?? null;
    lines.push(JSON.stringify({ rank: RANK.get(w) + 1, word: w, base: base ?? null, override: base !== undefined && OVERRIDES[base] !== undefined, chain: base !== undefined ? out[base] : null, group: r?.group ?? null, groups: r?.groups ?? 0, kind: r?.kind ?? null, senses: r?.senses ?? null, others: r?.others ?? null, text: r?.text?.slice(0, 1500) ?? null }));
  }
  writeFileSync('data/chains-top10k.jsonl', lines.join('\n') + '\n');
}
writeFileSync('data/flags.json', JSON.stringify(flagged.map(([w, f, v]) => ({ word: w, rank: (RANK.get(w) ?? -2) + 1, flags: f, chain: v, text: (reasons[w]?.text ?? '').slice(0, 1200) })), null, 1));

// Phase 3: decision inputs (P3.2 items 1-2): every spelling in the top N with two or more real etymologies,
// and every inflected form, with each etymology's parts of speech, meanings and chain. Written only with P3_DUMP=1.
if (process.env.P3_DUMP) {
  mkdirSync('data/raw/p3', { recursive: true });
  const N = +process.env.P3_DUMP > 100 ? +process.env.P3_DUMP : 10000;
  const fmtH = (hops) => hops.map((h) => `${h.code}:${h.form}${h.rel === 'bor' ? '(bor)' : ''}${h.ult ? '~' : ''}${h.uncertain ? '?' : ''}`).join(' < ');
  const describeGroups = (sp) => groupsFor(sp).filter((g) => !g.empty).map((g) => {
    const e = repEntry(g);
    let ch = '';
    try { ch = fmtH(chainFromEntry(e, nameToCode, LANGS).hops); } catch { /* */ }
    const pos = {};
    for (const x of g.entries) pos[x.p] = (pos[x.p] || 0) + x.k;
    return {
      key: g.key, spelling: sp, pos, senses: g.entries.reduce((a, x) => a + x.k, 0),
      flags: [g.onlyName && 'name', g.onlyAbbr && 'abbr', g.onlyAlt && 'alt', g.onlyForm && 'form'].filter(Boolean).join(','),
      glosses: g.entries.flatMap((x) => x.s.slice(0, 4).map((s) => `[${x.p}] ${s.g}${s.t?.length ? ' {' + s.t.filter((t) => !/^(?:form-of|alt-of)$/.test(t)).slice(0, 4).join(',') + '}' : ''}`)).slice(0, 8),
      text: proseOf(e).replace(/\s+/g, ' ').slice(0, 500),
      chain: ch,
    };
  });
  const multi = [], infl = [];
  for (const w of WORDS.slice(0, N)) {
    if (w.includes("'")) continue;
    const gs = describeGroups(w).filter((g) => g.flags !== 'name');
    const real = gs.filter((g) => !g.flags || (g.flags === 'form' && g.text.length > 30 && g.chain));
    const shipped = out[w] !== undefined ? out[w] : null;
    const base = lemmas[w] || VIA[w] || null;
    const fb = formBase(w);
    const capGs = spellings(w).filter((s) => s !== w).flatMap((s) => describeGroups(s));
    const rec = { word: w, rank: RANK.get(w) + 1, lemma: lemmas[w] || null, via: VIA[w] || null, formOf: fb ? { base: fb.base, pos: fb.pos } : null, shipped, groups: gs, capitalised: capGs.slice(0, 3) };
    if (real.length >= 2) multi.push(rec);
    if (base || fb) infl.push({ ...rec, baseGroups: describeGroups(base || fb.base).filter((g) => !g.flags || g.flags === 'form').slice(0, 5), baseShipped: out[base || fb.base] ?? null });
  }
  writeFileSync('data/raw/p3/multi.jsonl', multi.map((r) => JSON.stringify(r)).join('\n') + '\n');
  writeFileSync('data/raw/p3/inflections.jsonl', infl.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(`P3 dump: ${multi.length} multi-origin spellings, ${infl.length} inflected forms (top ${N})`);
}

const totalGz = sizes.reduce((a, s) => a + s[2], 0);
const report = {
  source: 'kaikki.org-dictionary-English.jsonl.gz (Wiktextract, from the 2026-10-01 Wiktionary dump), CC BY-SA 4.0',
  wordsInList: WORDS.length,
  coverageTop3000: { ...cov3k, excludedNamesAbbr: cov3k.excludedNamesAbbr.length, unresolved: cov3k.unresolved.length, unresolvedWords: cov3k.unresolved, excludedWords: cov3k.excludedNamesAbbr },
  coverageTop10000: { ...cov10k, excludedNamesAbbr: cov10k.excludedNamesAbbr.length, unresolved: cov10k.unresolved.length, unresolvedWords: cov10k.unresolved.slice(0, 400), excludedWords: cov10k.excludedNamesAbbr },
  coverageAll30000: { chain: cov30k.chain, note: cov30k.note, unknown: cov30k.unknown, none: cov30k.none },
  flags: { a_germanicThenRomance: flagCounts.a, b_afterPIE: flagCounts.b, c_unmarkedJumpToProto: flagCounts.c, d_wordsInBrackets: flagCounts.d, note: '[all shipped words, top 3,000]; whitelisted cases excluded' },
  overrides: Object.keys(OVERRIDES).length,
  gapfilled: Object.keys(GAPFILL).length,
  lemmas: Object.keys(lemmas).length,
  spellingVariantPairs: variantPairs.length,
  shippedWords: Object.keys(out).length,
  languagesUsed: Object.keys(langsOut).length,
  missingLanguageCodes: Object.fromEntries([...missingCodes].map(([c, ws]) => [c, { name: codeName.get(c) || '?', words: ws.length, examples: ws.slice(0, 4) }]).sort((a, b) => b[1].words - a[1].words)),
  goldenPassBeforeOverrides: `${goldenPassRaw}/${Object.keys(GOLDEN).length}`,
  goldenFails,
  gzipTotalKB: +(totalGz / 1024).toFixed(1),
  langsPlusLemmasGzipKB: +(sizes.filter((s) => /langs|lemmas/.test(s[0])).reduce((a, s) => a + s[2], 0) / 1024).toFixed(1),
  largestFileGzipKB: +(Math.max(...sizes.map((s) => s[2])) / 1024).toFixed(1),
  stillMissing: stillMissing.length,
};
writeFileSync('data/build-report.json', JSON.stringify(report, null, 2));
// spot-check sample: 30 random top-2000 words (seeded)
let seed = 20261204;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pool = WORDS.slice(0, 2000).filter((w) => Array.isArray(out[w]) && !(w in OVERRIDES));
const sample = [];
while (sample.length < 30 && pool.length) sample.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
const fmt = (hops) => hops.map((h) => `${h[1]} (${langsOut[h[0]]?.name || h[0]}${String(h[2]).startsWith('bor') ? ', borrowed' : String(h[2]).startsWith('root') ? ', English base' : String(h[2]).startsWith('cal') ? ', modelled on' : ''}${String(h[2]).includes('~') ? ', ultimately' : ''})`).join(' ← ');
writeFileSync('data/spot-check.md', sample.map((w) => `- **${w}** ← ${fmt(out[w])}`).join('\n') + '\n');

console.log('\n=== Babel Atlas data build (Phase 2, kaikki/Wiktextract) ===');
for (const c of [cov3k, cov10k]) console.log(`Top ${c.n}: chain ${c.chain}, stated origin/note ${c.note}, unknown ${c.unknown}, unresolved ${c.unresolved.length} (${((c.unresolved.length / c.n) * 100).toFixed(2)}%), names/abbreviations excluded ${c.excludedNamesAbbr.length}`);
console.log(`All 30,000: chain ${cov30k.chain}, note ${cov30k.note}, unknown ${cov30k.unknown}, none ${cov30k.none}`);
console.log(`Unresolved top 3,000: ${cov3k.unresolved.slice(0, 40).join(' ')}`);
console.log(`Flags [all, top3k]: a ${flagCounts.a}  b ${flagCounts.b}  c ${flagCounts.c}  d ${flagCounts.d}`);
console.log(`Golden words before overrides: ${goldenPassRaw}/${Object.keys(GOLDEN).length}`);
for (const f of goldenFails) console.log('   golden miss: ' + f);
console.log(`Missing language codes: ${missingCodes.size} — ${[...missingCodes].sort((a, b) => b[1].length - a[1].length).slice(0, 30).map(([c, ws]) => `${c}=${codeName.get(c) || '?'}(${ws.length})`).join(', ')}`);
console.log(`Lemmas: ${report.lemmas} (spelling pairs ${variantPairs.length})  Shipped words: ${report.shippedWords}  Languages used: ${report.languagesUsed}`);
for (const [p, r, g] of sizes.filter((s) => !/words\//.test(s[0]))) console.log(`   ${p.padEnd(32)} ${(r / 1024).toFixed(1).padStart(8)} KB ${(g / 1024).toFixed(1).padStart(8)} KB gz`);
console.log(`Total gzip: ${report.gzipTotalKB} KB; langs+lemmas gzip: ${report.langsPlusLemmasGzipKB} KB; largest file gzip: ${report.largestFileGzipKB} KB`);
