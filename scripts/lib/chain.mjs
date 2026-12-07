// Phase 2 chain rules: read ONE English Wiktionary entry (kaikki/Wiktextract slim record) and return its
// ancestor chain in the order the entry itself writes it. Never follows other languages' entries.
//
// Two kinds of entry:
//  - classic: the prose is written with {{inh}}/{{bor}}/{{der}}… templates (codes + terms in arguments);
//  - "etymology tree" ({{etymon}}): the prose is generated, and the text starts with a tree outline whose
//    lines read "<Language> <term>". Each outline line found verbatim in the prose becomes a step.
// In both cases a step is accepted only if the text between it and the previous step is a chain
// connector ("from", "borrowed from", "; from", "ultimately from"…), not a comparison, a cognate list,
// a parallel source ("Anglo-Norman x, Old French y" keeps the first), or text in parentheses.

export const ANCESTOR_TEMPLATES = new Set(['inh', 'inh+', 'inh-lite', 'bor', 'bor+', 'bor-lite', 'ubor', 'lbor', 'slbor', 'obor', 'learned borrowing', 'der', 'der+', 'der-lite', 'uder', 'inherited', 'borrowed', 'derived']);
const BORROW_TEMPLATES = new Set(['bor', 'bor+', 'bor-lite', 'ubor', 'lbor', 'slbor', 'obor', 'learned borrowing', 'borrowed']);
const INHERIT_TEMPLATES = new Set(['inh', 'inh+', 'inh-lite', 'inherited']);
// Wiktionary sub-variety codes -> the language we place on the map
export const CODE_ALIAS = {
  'la-cla': 'la', 'ang-ang': 'ang', 'ang-nor': 'ang', 'ang-wsx': 'ang', 'ang-ken': 'ang', 'enm-nor': 'enm', 'enm-esc': 'enm', 'enm-sou': 'enm', 'enm-mid': 'enm',
  'en-ear': 'en', 'LL.': 'la-lat', 'ML.': 'la-med', 'L.': 'la', 'la-eme': 'la-med', 'es-MX': 'es', 'pt-BR': 'pt', 'nds-de': 'nds', 'nds-nl': 'nds',
  'cmn-wadegiles': 'cmn', 'cmn-pinyin': 'cmn', 'lzh-lit': 'lzh', 'oc-pro': 'oc', 'fro-pic': 'fro-nor', 'fr-CA': 'fr-CA', 'en-US': 'en', 'en-GB': 'en',
  'nan-hbl': 'nan', 'nan-hok': 'nan', 'zh-min-nan': 'nan', 'mul-tax': 'mul', 'grc-koi': 'grc', 'grc-att': 'grc', 'grc-ion': 'grc', 'grc-dor': 'grc',
  'NL.': 'la-new', 'non-oen': 'non', 'non-own': 'non', 'es-US': 'es', 'es-AR': 'es', 'oc-pro-old': 'pro', 'fr-lou': 'fr-CA', 'xno-law': 'xno', 'cel-bry': 'cel-bry-pro',
  'enm-wmi': 'enm', 'enm-kent': 'enm', 'roa-pro': 'la-vul', 'ar-egy': 'arz', 'fa-cls': 'fa', 'ota-ear': 'ota', 'it-oit': 'roa-oit', 'es-ear': 'es', 'frm-mid': 'frm', 'goh-fra': 'goh', 'gmh-bav': 'gmh',
};
export const normCode = (c) => { c = String(c || '').split(',')[0].trim(); return CODE_ALIAS[c] || c; };
export const CALQUE_TEMPLATES = new Set(['cal', 'clq', 'calque', 'partial calque', 'pcal', 'sl', 'semantic loan', 'psm', 'phono-semantic matching']);

/** Strip Wiktionary inline modifiers and link syntax from a template term. */
export function cleanTerm(t) {
  if (typeof t !== 'string') return '';
  // <t:…>, <id:…>, and nested chains such as Julie<ety:bor<xno:julie<…>>> (Phase 3 item 6: any depth)
  let s = t;
  for (let i = 0; i < 12 && /<[^<>]*>/.test(s); i++) s = s.replace(/<[^<>]*>/g, '');
  s = s.replace(/[<>]/g, '');
  s = s.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/#.*$/, '').trim();
  // a list of spellings ("felawe,felowe", "sens, sen, san", "Acadēmīa//acadēmīa"): one spelling, the first
  // (Middle and Old English steps then take the one closest to the headword, see closestVariant)
  if (/,|\/\//.test(s) && !/^[,/]/.test(s)) s = s.split(/\s*(?:,|\/\/)\s*/).filter(Boolean)[0] || s;
  if (s === '-' || s === '—') return '';
  return s;
}

/** A form must not carry words in brackets ("(via) strāta" -> "strāta"); single-letter PIE notation such as *(s)kewH- stays. */
export function tidyForm(f) {
  let s = f.replace(/\s*\((?:[^()]{2,})\)\s*/g, (m, off) => (/^\s*\((\p{L}{1,2}|\p{L}?ₓ?[₀-₉]?)\)\s*$/u.test(m) ? m : ' ')).trim();
  // in attested forms a bracket marks an optional spelling (then(ne)), an article ((li) dis mals) or a
  // gloss in another script (삼성(三星)); the plain form is enough. Reconstructed forms keep their
  // optional sounds (*(s)kewH-), which is standard notation.
  if (!s.startsWith('*')) s = s.replace(/\s*\([^()]*\)\s*/g, ' ').trim();
  s = s.replace(/^\^/, '');
  s = s.replace(/\s{2,}/g, ' ');
  if (s.startsWith('* ')) s = '*' + s.slice(2);
  return s;
}

/** Remove the "Etymology tree" outline that precedes the prose in {{etymon}} entries. Returns { prose, tree }. */
export function splitTree(x, word) {
  // some entries start with a "PIE word / *form" box before the outline (name, four, seven)
  if (/^PIE word\n[^\n]*\n/.test(x)) x = x.replace(/^PIE word\n[^\n]*\n/, '');
  if (!x.startsWith('Etymology tree\n')) return { prose: x, tree: [] };
  const lines = x.split('\n');
  let end = -1;
  for (let i = 1; i < lines.length; i++) if (lines[i] === `English ${word}` || lines[i] === `English ${word}?`) { end = i; break; }
  if (end < 0) {
    // fall back: the outline ends before the first line that reads like a sentence
    for (let i = 1; i < lines.length; i++) if (/[.,;:]\s|\bfrom\b|^(From|Borrowed|Inherited|Learned|Probably|Possibly|Perhaps|Uncertain|Unknown)/.test(lines[i])) { end = i - 1; break; }
  }
  if (end < 0) return { prose: '', tree: lines.slice(1) };
  return { prose: lines.slice(end + 1).join('\n'), tree: lines.slice(1, end + 1) };
}

/** Parentheses depth at every index (curly quotes inside glosses are fine; brackets [ ] count too). */
function depthMap(text) {
  const d = new Int8Array(text.length + 1);
  let k = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') k++;
    d[i] = k;
    if ((c === ')' || c === ']') && k > 0) k--;
  }
  d[text.length] = k;
  return d;
}

/** Text between two steps with parenthesised parts removed. */
const unparen = (s) => {
  let prev;
  do { prev = s; s = s.replace(/\([^()]*\)/g, ' ').replace(/\[[^[\]]*\]/g, ' '); } while (s !== prev);
  return s;
};

const SENTENCE_BREAK = /(?:[.!?]["”’)]*\s+(?=[A-Z*"“‘(])|\n)/;
const CONNECTOR = /\b(from|via|through|borrow(?:ed|ing)|loan(?:ed|word)?|inherited|derived|derivation|calque[ds]?|ultimately|whence|out of|of|based on|(?:its|their) (?:etymon|source|origin))\b|←|<</i;
const REJECT = /\b(compare|cf\.?|cognate|cognates|related|akin|influen(?:ced|ce)|alongside|as well as|conflat(?:ed|ion)|blend|analogy|reinforced|see|confused|contaminat|not from|unrelated|rather than|instead of|doublet|displac|replac|supersed|equivalent|same as|like)\b|\+/i;
const PARALLEL = /^[\s,;/]*(?:(?:and|or|and\/or|also|and also|plus)\s*)?[\s,;/]*$/i;
const UNCERTAIN = /\b(perhaps|possibly|probably|maybe|likely|presumably|apparently|uncertain|unclear|doubtful|may be|might be|could be|conjectur|speculat|disputed|traditionally|supposedly|allegedly)\b|\?/i;
/** Phase 3 item 9: hedges that, earlier in the same sentence, cover every step after them */
const SENTENCE_HEDGE = /\b(perhaps|possibly|probably|uncertain|unclear|disputed|traditionally|of unknown origin)\b/i;
const CALQUE_TEXT = /\b(calque|calqued|loan[- ]translation|translat(?:ed|ion) of|semantic loan|modell?ed on|patterned on)\b/i;
const BORROW_TEXT = /\b(borrow(?:ed|ing)|loan(?:ed|word)?|learned borrowing|adopted)\b/i;
const ULTIMATELY = /\bultimately\b|\bin the end\b|\beventually\b/i;
// the whole new sentence, up to the step, must read "The <language> word is (ultimately) from" / "Ultimately from" / "Itself from"
const CONTINUE_SENTENCE = /^\s*(?:(?:the|this|that|its)\s+(?:[\p{L}-]+\s+){0,4}(?:word|term|form|verb|noun|adjective|root|stem)\s+(?:is|was|comes?|came|derives?|itself)\s+(?:(?:ultimately|probably|possibly|perhaps|in turn|itself)\s+)*(?:a\s+)?(?:borrowed\s+|derived\s+|inherited\s+|borrowing\s+|loan\s+)?(?:from|of)|(?:ultimately|further|itself|in turn|thence)\s+(?:(?:probably|possibly|perhaps)\s+)?(?:borrowed\s+|derived\s+)?from)\s*$/iu;

/**
 * Collect candidate steps from one entry, in text order.
 * Each candidate: { code, term, gloss, kind: 'inh'|'bor'|'der'|'cal', start, end, alt }
 */
export function candidates(entry, nameToCode) {
  const r = candidatesInner(entry, nameToCode);
  return { ...r, cands: proseSteps(r.text, r.cands, nameToCode) };
}

// words after "from" that are not word forms
const NOT_FORM = new Set('the a an which whom whose this that these those its his her their it earlier older same root stem verb noun adjective adverb word words term name names elements element source sources there here where one two both all either each another other some unknown uncertain obscure an earlier origin origins descent stock extraction derivation provenance components parts'.split(' '));
let firstWordsCache = null;
// prefixes and prepositions that start a compound; the chain follows the other part
const COMPOUND_PREFIXES = new Set('a ab abs ad ante circum com con co contra de dē di dī dis e ē ex ēx extra in inter intrō intro ob per post prae prō pro re red retro sē se sub super trāns trans par en es des syn sym ana apo dia epi hyper hypo kata meta para peri ā be ge for'.split(' '));

/**
 * Steps the entry writes without templates:
 *  - "from Latin supplementum, from supplere (“to provide”)": the second form, with no language named, is an
 *    older word of the same language (code null: the previous step's language);
 *  - entries with no templates at all ("Borrowed from Latin interim."): "<Language> <form>" after "from".
 */
function proseSteps(text, cands, nameToCode) {
  if (!text) return cands;
  const out = [...cands];
  const taken = (i) => out.some((c) => c.end > c.start && i >= c.start && i < c.end);
  if (!out.length) {
    if (!firstWordsCache) firstWordsCache = new Set(nameToCode.byLength.map(([n]) => n.split(' ')[0]));
    const re = /\b(?:[Ff]rom|via|of)\s+(?=\p{Lu})/gu;
    let m;
    while ((m = re.exec(text))) {
      const at = m.index + m[0].length;
      const rest = text.slice(at, at + 80);
      if (!firstWordsCache.has(rest.split(/[\s,.;()]/)[0])) continue;
      let lang = null;
      for (const [name, code] of nameToCode.byLength) if (rest.startsWith(name + ' ')) { lang = { name, code }; break; }
      if (!lang || lang.code === 'en') continue;
      const fm = rest.slice(lang.name.length + 1).match(/^(\*?[\p{L}\p{M}][\p{L}\p{M}ʰʷʲʼ'’₀-₉-]*)/u);
      if (!fm || NOT_FORM.has(fm[1].toLowerCase())) continue; // "of French origin"
      const g =rest.slice(lang.name.length + 1 + fm[1].length).match(/^\s*\(([^()]*?)“([^”]*)”/);
      out.push({ code: normCode(lang.code), term: fm[1], gloss: g ? g[2] : '', kind: 'der', start: at, end: at + lang.name.length + 1 + fm[1].length, src: 'prose' });
    }
  }
  if (!out.length) return out;
  // Two ways the text names an older word of the same language without naming the language again:
  //   "…X (“g”), from Y"                         (descriptor words allowed: "deverbal from", "ultimately from")
  //   "…X, perfect passive participle of Y"       (prōiectus < prōiciō, extrēmus "the superlative of" exter,
  //                                                hospitem "accusative of" hospes, pūpillus "variant of" pūpulus)
  const FROM_LEAD = '(?:(?:ultimately|itself|in turn|probably|possibly|perhaps|apparently|deverbal|denominal|derived|back-formed|formed|contracted|shortened)\\s+)*from\\s+';
  const GRAM = '(?:perfect|present|past|future|passive|active|first-person|singular|plural|feminine|masculine|neuter|nominative|accusative|genitive|ablative|dative|oblique|stem|infinitive|superlative|comparative|participle|variant|diminutive|frequentative|inchoative|intensive|augmentative|contraction|inflected|inflection|substantivized|substantivised|verbal|adjectival|noun|form)';
  const OF_LEAD = `(?:the\\s+|a\\s+|an\\s+)?(?:${GRAM}\\s+){1,5}of\\s+(?:the\\s+)?(?:(?:verb|noun|adjective|root|stem)\\s+)?`;
  const FORM = '(\\*?[\\p{L}\\p{M}][\\p{L}\\p{M}ʰʷʲʼ\'₀-₉-]*)';
  // a prefix or preposition joined to a word ("from ex + spectō", "from par- + fornir"): the line goes on
  // through the word, not the prefix
  const PREFIX = `(?:${[...COMPOUND_PREFIXES].join('|')}|\\p{Ll}+-)`;
  const GL = '(?:\\s*\\([^()]*\\))?';
  for (const c of out) {
    if (!COMPOUND_PREFIXES.has(String(c.term || '').replace(/-$/, ''))) continue;
    const m = text.slice(c.end).match(new RegExp(`^${GL}\\s*\\+\\s*${FORM}`, 'u'));
    if (!m || /^\*?-|-$/.test(m[1]) || !/^\*?\p{Ll}/u.test(m[1])) continue;
    const at = c.end + m[0].length - m[1].length;
    const g = text.slice(at + m[1].length).match(/^\s*\(([^()]*?)“([^”]*)”/);
    Object.assign(c, { term: m[1], gloss: g ? g[2] : '', start: at, end: at + m[1].length, compound: true });
  }
  const patterns = [
    { re: new RegExp(`(?:^|[,;:]\\s*|\\s)${FROM_LEAD}${FORM}`, 'gu'), between: new RegExp(`^(?:,\\s*\\*?[\\p{L}\\p{M}ʰʷʲ'-]+)*\\s*(?:\\([^()]*\\)\\s*){0,2}[,;]?\\s*${FROM_LEAD}$`, 'u') },
    { re: new RegExp(`[,;]\\s*${OF_LEAD}${FORM}`, 'giu'), between: new RegExp(`^(?:,\\s*\\*?[\\p{L}\\p{M}ʰʷʲ'-]+)*\\s*(?:\\([^()]*\\)\\s*){0,2}[,;]\\s*${OF_LEAD}$`, 'iu') },
    { re: new RegExp(`(?:^|[,;:]\\s*|\\s)${FROM_LEAD}${PREFIX}${GL}\\s*\\+\\s*${FORM}`, 'gu'), between: new RegExp(`^(?:,\\s*\\*?[\\p{L}\\p{M}ʰʷʲ'-]+)*\\s*(?:\\([^()]*\\)\\s*){0,2}[,;]?\\s*${FROM_LEAD}${PREFIX}${GL}\\s*\\+\\s*$`, 'u') },
  ];
  for (let round = 0; round < 6; round++) {
    let added = 0;
    for (const { re, between: betweenRe } of patterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const form = m[1];
        const at = m.index + m[0].length - form.length;
        if (taken(at) || NOT_FORM.has(form.toLowerCase())) continue;
        if (!form.startsWith('*') && !/^\p{Ll}/u.test(form)) continue; // language names and proper names start with a capital
        if (form.endsWith('-') || /^\*?-/.test(form)) continue; // affixes
        // must be followed by a gloss, a comma/full stop, or the end: not "+" (a compound) or more words
        const after = text.slice(at + form.length);
        const tail = after.match(/^\s*(?:\(([^()]*?)(?:“([^”]*)”)?[^()]*\))?\s*(?=[,.;:]|$)/);
        if (!tail) continue;
        // only right after an existing step
        const prevC = out.filter((c) => c.end <= m.index + 1).sort((a, b) => b.end - a.end)[0];
        if (!prevC) continue;
        if (!betweenRe.test(text.slice(prevC.end, at))) continue;
        out.push({ code: null, term: form, gloss: tail[2] || '', kind: 'same', start: at, end: at + form.length, src: 'same', compound: /\+\s*$/.test(text.slice(prevC.end, at)) });
        added++;
      }
    }
    if (!added) break;
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

const foldForm = (s) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/ȝ/g, 'y').replace(/[þð]/g, 'th').replace(/æ/g, 'ae').replace(/ƿ/g, 'w').replace(/^\*/, '');
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const LIST_STOP = new Set('from and or via whence see compare also the a of in as with'.split(' '));
/** The spelling of an English-stage step closest to the headword, among the template's, the text's list and the outline's. */
export function closestVariant(entry, code, term, after) {
  const head = foldForm(entry.w);
  const cands = [];
  const add = (f, pri) => {
    f = cleanTerm(f).trim();
    if (!f || !/\p{L}/u.test(f)) return;
    const c = cands.find((x) => x.f === f);
    if (c) c.pri = Math.min(c.pri, pri);
    else cands.push({ f, pri });
  };
  for (const v of term.split(/\s*\/\/?\s*/)) add(v, 1);
  // Old English keeps its standard spelling (ēage, not the variant ēge); only Middle English lists are read
  const m = code === 'enm' ? after.match(/^((?:\s*(?:,|\/)\s*\*?[\p{L}\p{M}ȝþðƿæ'-]+)+)/u) : null;
  if (m) for (const v of m[1].split(/[,/]/)) { const t = v.trim(); if (t && !LIST_STOP.has(t)) add(t, 2); }
  for (const [name, args] of entry.T || []) {
    if (name !== 'etymon' && name !== 'ety') continue;
    for (const k of ['3', '4', '5']) {
      const a = String(args[k] || '');
      if (a.startsWith(code + ':')) add(a.slice(code.length + 1).replace(/<[^>]*>/g, ''), 0);
    }
  }
  if (cands.length < 2) return term.split('//')[0];
  cands.sort((x, y) => editDistance(foldForm(x.f), head) - editDistance(foldForm(y.f), head) || x.pri - y.pri);
  return cands[0].f;
}

function candidatesInner(entry, nameToCode) {
  const { prose, tree } = splitTree(entry.x || '', entry.w);
  const text = prose;
  const out = [];
  const anc = entry.T.filter((t) => ANCESTOR_TEMPLATES.has(t[0]) || CALQUE_TEMPLATES.has(t[0]));
  // de-duplicate repeated templates (kaikki sometimes lists one twice)
  const seenT = new Set();
  let cursor = 0;
  for (const [name, args, expansion] of anc) {
    if (String(args['1'] || '') !== 'en') continue;
    const code = normCode(args['2']);
    const alt = cleanTerm(args['4']);
    // the link target is sometimes a stem and the text shows the full word ("Old French reflecter", linked to "reflect")
    const t3 = cleanTerm(args['3']);
    let term = t3 && alt && !/\s/.test(alt) && alt.length > t3.length && alt.startsWith(t3) && !t3.endsWith('-') ? alt : t3 || alt;
    const key = `${code}|${term}`;
    if (seenT.has(key)) continue;
    seenT.add(key);
    if (!code || code.includes(':')) continue;
    // locate in the text: by the expansion, else by the displayed term, else at the cursor
    let at = expansion ? text.indexOf(expansion, cursor) : -1;
    let len = expansion ? expansion.length : 0;
    if (at < 0 && expansion) { const e2 = expansion.split(' (')[0]; at = text.indexOf(e2, cursor); len = e2.length; }
    if (at < 0) { const shown = alt || term; const i = shown ? text.indexOf(shown.replace(/^\*/, ''), cursor) : -1; if (i >= 0) { at = i; len = shown.length; } }
    if (at < 0) { at = cursor; len = 0; }
    // Phase 3 item 6: a Middle or Old English step written as a list of spellings ("Middle English salve, self,
    // silf"; "boy//boye") shows the spelling closest to the headword (self, not salve; heed, not efd)
    if ((code === 'enm' || code === 'ang') && term && len > 0) term = closestVariant(entry, code, term, text.slice(at + len, at + len + 300));
    const gloss = cleanTerm(args['5'] || args.t || args.gloss || '');
    const kind = CALQUE_TEMPLATES.has(name) ? 'cal' : BORROW_TEMPLATES.has(name) ? 'bor' : INHERIT_TEMPLATES.has(name) ? 'inh' : 'der';
    out.push({ code, term, gloss, kind, start: at, end: at + len, src: 'template' });
    cursor = at + len;
  }
  if (!tree.length) return { text, cands: out, tree };
  // {{etymon}} entries: outline lines "<Language> <term>" found verbatim in the prose. Merged with any
  // templates (some entries mix both); a template step wins where both name the same step.
  const fromTemplates = out.splice(0);
  cursor = 0;
  const lines = tree.map((l) => l.replace(/(bor\.|der\.|inh\.|calq\.|cal\.|sl\.|lbor\.|ubor\.|\?)+$/, '').trim());
  const used = new Set();
  // walk the prose; at each position find the earliest line occurrence
  for (;;) {
    let best = null;
    for (let li = 0; li < lines.length; li++) {
      if (used.has(li)) continue;
      const L = lines[li];
      const i = text.indexOf(L, cursor);
      if (i < 0) continue;
      // must be a whole "Language term" at a word boundary
      const after = text[i + L.length];
      if (after && /[\p{L}\p{M}]/u.test(after)) continue;
      if (!best || i < best.i || (i === best.i && L.length > best.L.length)) best = { i, L, li };
    }
    if (!best) break;
    used.add(best.li);
    // split "Language term" using the longest known language-name prefix
    let lang = null;
    for (const [name, code] of nameToCode.byLength) {
      if (best.L.startsWith(name + ' ')) { lang = { name, code }; break; }
    }
    cursor = best.i + best.L.length;
    if (!lang || lang.code === 'en') continue;
    const term = best.L.slice(lang.name.length + 1).trim();
    const g = text.slice(cursor).match(/^\s*\(([^()]*?)“([^”]*)”\)/);
    out.push({ code: normCode(lang.code), term, gloss: g ? g[2] : '', kind: 'der', start: best.i, end: cursor, src: 'tree' });
  }
  const merged = [...fromTemplates.filter((t) => t.end > t.start)];
  for (const c of out) if (!merged.some((t) => t.code === c.code && Math.abs(t.start - c.start) < 40)) merged.push(c);
  // templates that could not be placed in the text go last, in their own order
  for (const t of fromTemplates) if (t.end === t.start && !merged.some((m) => m.code === t.code)) merged.push({ ...t, start: 1e9, end: 1e9 });
  merged.sort((a, b) => a.start - b.start);
  return { text, cands: merged, tree };
}

/**
 * Turn candidates into a chain. langs: the curated language table (periods, parents, recon).
 * Returns { hops: [{code, form, rel, gloss, uncertain, ult}], stoppedBy, notes[] }.
 */
export function chainFromEntry(entry, nameToCode, langs, opts = {}) {
  const { text, cands } = candidates(entry, nameToCode);
  const depth = depthMap(text);
  const hops = [];
  let prev = 'en';
  let cursor = 0;
  let stoppedBy = '';
  const isAncestor = (child, anc) => {
    let c = langs[child]?.parent;
    for (let i = 0; c && i < 25; i++) { if (c === anc) return true; c = langs[c]?.parent; }
    return false;
  };
  const topProto = (c) => c === 'ine-pro' || (langs[c]?.recon && !langs[c]?.parent);
  const olderOk = (p, c) => {
    const P = langs[p], L = langs[c];
    if (!P || !L) return true; // unknown language: decided later by the table check
    const slack = !L.recon && !P.recon && L.from >= 1000 ? 150 : 0;
    return L.from <= P.to + slack && L.year <= P.to + slack;
  };
  // after a second source ("and partly from X", "or possibly from Y") the following steps belong to that
  // source, not to ours; they are skipped until the text joins the lines again ("both from", "all ultimately from")
  let sideLine = ''; // '' | 'and' | 'or'
  let langOnlyEnd = -1; // end of a step that named only a language ("Hindustani (Hindi x / Urdu y)")
  for (const cand of cands) {
    const firstInParens = langOnlyEnd >= 0 && /^\s*\(\s*$/.test(text.slice(langOnlyEnd, cand.start));
    if (!firstInParens && cand.start > 0 && depth[cand.start] > 0 && !(cand.src === 'template' && cand.end === cand.start)) continue; // inside brackets
    langOnlyEnd = -1;
    const rawGap = firstInParens ? '' : text.slice(cursor, cand.start);
    // a compound "from ex + spectō": the prefix and the "+" are not a side line
    const gap = cand.compound ? unparen(rawGap).replace(/[^,;+]*\+\s*$/, ' from ') : unparen(rawGap);
    if (hops.length || cursor > 0) {
      const parts = gap.split(SENTENCE_BREAK);
      if (parts.length > 1) {
        // a new sentence continues the chain only when it plainly says so ("The Old French word is from …")
        const last = parts[parts.length - 1];
        const calqueStart = /^\s*(?:an?\s+)?(?:calque|calqued|borrowed|borrowing|loan)\b/i.test(last);
        if (!(CONTINUE_SENTENCE.test(last) || calqueStart) || /\b(sense|meaning|usage|spelling|pronunciation)\b/i.test(last) || REJECT.test(last)) { stoppedBy = 'sentence'; break; }
      } else if (hops.length) {
        if (sideLine) {
          const rejoin = sideLine === 'and' ? /\b(?:both|all|each|ultimately)\b/i : /\b(?:both|all|each|either way|in either case)\b/i;
          if (!rejoin.test(gap)) { cursor = cand.end; continue; }
          sideLine = '';
        }
        if (REJECT.test(gap)) { sideLine = 'or'; cursor = cand.end; continue; } // what follows "influenced by X" or "compare X" is X's history
        if (PARALLEL.test(gap)) { cursor = cand.end; continue; }
        // a second source joined by "and (partly) from" / "or from" is a parallel origin: keep the first line only
        if (/\b(?:and|or|also|alternatively)[\s,]+(?:(?:alternatively|also|later|earlier|partly|perhaps|possibly|probably|directly|indirectly|maybe)[\s,]+)*(?:from|via|through)\b|\b(?:and|or)\s*$|;\s*partly\s+(?:from|via|through)\b/i.test(gap)) {
          // (Milestone 1: "partly from Old French roller …; partly from Anglo-Latin rollāre" is a second source too)
          // a bare list of languages ("Anglo-Norman X, Middle French Y, and Old French Z, from Latin") is not a second source
          if (!/\b(?:and|or)\s*$/i.test(gap)) sideLine = /\b(?:or|alternatively)\b/i.test(gap) ? 'or' : 'and';
          cursor = cand.end; continue;
        }
        if (!CONNECTOR.test(gap)) { cursor = cand.end; continue; }
      } else if (REJECT.test(gap) && !/\bfrom\b/i.test(gap.split(REJECT)[0] || '')) {
        cursor = cand.end; continue;
      }
    }
    if (cand.kind === 'same') {
      // an older word of the same language, written without naming the language again
      const last = hops[hops.length - 1];
      const f = tidyForm(cand.term);
      if (!last || last.code === 'en' || !f || f === last.form || (langs[last.code]?.recon && !f.startsWith('*')) || hops.some((h) => h.form === f)) { cursor = cand.end; continue; }
      if (topProto(last.code)) break;
      // an attested (unstarred) word after a Vulgar Latin one is Latin (*modellus, diminutive of modulus)
      const sameCode = last.code === 'la-vul' && !f.startsWith('*') ? 'la' : last.code;
      hops.push({ code: sameCode, form: f, rel: 'inh', gloss: cand.gloss || '', uncertain: UNCERTAIN.test(gap), ult: false });
      if (sameCode !== last.code) prev = sameCode;
      cursor = cand.end;
      continue;
    }
    const code = cand.code;
    if (code === prev && prev !== 'en' && hops.length) {
      // "Latin vīllāticus, ultimately from Latin villa": an older word of the same language, named again
      const last = hops[hops.length - 1];
      const f = tidyForm(cand.term || '');
      if (f && f !== last.form && !hops.some((h) => h.form === f) && !/^\*?-|-$/.test(f) && CONNECTOR.test(gap) && !REJECT.test(gap) && !(langs[code]?.recon && !f.startsWith('*'))) {
        if (topProto(code)) { cursor = cand.end; continue; }
        hops.push({ code, form: f, rel: 'inh', gloss: cand.gloss || '', uncertain: UNCERTAIN.test(gap), ult: ULTIMATELY.test(gap) });
      }
      cursor = cand.end;
      continue;
    }
    if (code === prev || hops.some((h) => h.code === code)) { cursor = cand.end; continue; }
    if (isAncestor(code, prev)) { cursor = cand.end; continue; } // never step to a descendant
    if (!olderOk(prev, code)) { cursor = cand.end; continue; }
    const form0 = tidyForm(cand.term);
    if (!form0 || !/\p{L}/u.test(form0)) { if (cand.end > cand.start) langOnlyEnd = cand.end; continue; } // a language with no form ("from a Bantu language") does not move the cursor
    if (/^-|-$/.test(form0) && !langs[code]?.recon) { cursor = cand.end; continue; } // a bare affix is not an ancestor
    if (/^\*?-/.test(form0)) { cursor = cand.end; continue; } // nor is a reconstructed suffix (*-ōną)
    let form = form0;
    if (langs[code]?.recon && !form.startsWith('*')) form = '*' + form;
    let rel;
    if (cand.kind === 'cal' || CALQUE_TEXT.test(gap.slice(-40))) rel = 'cal';
    else if (cand.kind === 'bor') rel = 'bor';
    else if (cand.kind === 'inh') rel = 'inh';
    else if (BORROW_TEXT.test(gap.slice(-45))) rel = 'bor';
    else rel = isAncestor(prev, code) ? 'inh' : 'bor';
    // an "inherited" template to a language outside the previous one's line is really a borrowing step
    if (rel === 'inh' && prev !== 'en' && !isAncestor(prev, code)) rel = 'bor';
    if (rel === 'inh' && prev === 'en' && !isAncestor('en', code)) rel = 'bor';
    // Phase 3 item 9: a hedge anywhere earlier in the same sentence covers this step too ("Of uncertain
    // origin; from …"), except one inside brackets, which is about something else
    const sentStart = Math.max(text.lastIndexOf('. ', cand.start), text.lastIndexOf('\n', cand.start), 0);
    const prefix = text.slice(sentStart, cand.start).replace(/\([^()]*\)/g, '');
    const uncertain = UNCERTAIN.test(gap) || SENTENCE_HEDGE.test(prefix);
    const P = langs[prev];
    const L = langs[code];
    const isProto = !!L?.recon && /^Proto-/.test(L?.name || '');
    // a jump: from a language attested after 500 CE straight to a proto-language that is not its parent or grandparent
    let ult = ULTIMATELY.test(gap);
    if (P && !P.recon && P.from >= 500 && isProto && !isDirectParent(prev, code, langs)) ult = true;
    const hop = { code, form, rel, gloss: cand.gloss || '', uncertain, ult };
    hops.push(hop);
    cursor = cand.end;
    prev = code;
    if (rel === 'cal') { stoppedBy = 'calque'; break; } // the model is not the word's ancestor
    if (topProto(code)) { stoppedBy = 'proto'; break; }
  }
  return { hops, stoppedBy, text };
}

/** true when `anc` is the parent, or the parent's parent, of `child` (one skipped stage is fine). */
function isDirectParent(child, anc, langs) {
  let c = langs[child]?.parent;
  for (let i = 0; c && i < 2; i++) { if (c === anc) return true; c = langs[c]?.parent; }
  return false;
}
