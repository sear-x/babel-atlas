// Phase 3 review round 1, item A1: histories that stop early are continued BY RULE.
// A chain whose last step is in a language that is rarely the true end of a word's history (Middle or Old
// English, Old/Middle French, Anglo-Norman, a modern language, Old Norse, ...) goes on, trying in this order:
//   R1 "the same form elsewhere": the last step (language + form, or + stem without the verb ending) is a step
//      of another shipped chain that goes further back (could: Old English cunnan is a step of can's chain);
//   R3 "the sister meaning": another meaning of the same spelling has a step in the same language whose form
//      shares its stem (check the verb, Old French eschequier; check the noun, Old French eschec): a verb made
//      from a noun follows the noun;
//   R5 "the entry goes on": the entry's text carries on right after the last form ("specan ... irregular
//      alteration of earlier sprecan, from Proto-West Germanic *sprekan, from Proto-Germanic *sprekaną ...");
//   R6 "the named source form": the text right after the last form names another form of the same language
//      ("veue, past participle of veoir") that is a step of another shipped chain;
//   R2 "the base word": the entry names the English word the last form is made from ("from governer (see
//      govern) + -ment", "equivalent to ne + ever", "corresponding to nation + -al") -> that word's steps
//      older than the last step. A word named only in "(see X)" must be part of the word (govern, government);
//   R4 "the head of a compound": the last step is a compound of forms known from other chains (Old English
//      hlāf + weard, wīf + mann) -> continue with the head, the last part.
// A continuation only ever adds steps older than the last one, never a step already in the chain.
// The steps added are marked uncertain when the text joining them hedges (probably, perhaps, possibly).
import { isHyphenAffix } from '../../lib/affix.mjs';

export const STOP_LANGS = new Set(['enm', 'ang', 'fro', 'xno', 'frm', 'fr', 'en', 'it', 'es', 'pt', 'nl', 'de', 'da', 'sv', 'nb', 'nn', 'no', 'ca', 'oc', 'pro', 'non', 'dum', 'gml', 'goh', 'gmh', 'osx', 'odt', 'ofs', 'frk', 'roa-opt', 'osp', 'roa-oit', 'sco', 'gd', 'ga', 'cy']);

const ENGLISH_STAGE = new Set(['en', 'enm', 'ang']);
// round 2, R3: the earlier stages of one language line (a sister meaning's step counts only from these)
const EARLIER = { en: ['enm', 'ang'], enm: ['ang'], frm: ['fro', 'xno'], fr: ['frm', 'fro', 'xno'], xno: ['fro'], nl: ['dum', 'odt'], dum: ['odt'], de: ['gmh', 'goh'], gmh: ['goh'], sco: ['enm', 'ang'], it: ['roa-oit'], es: ['osp'], da: ['non'], sv: ['non'], is: ['non'], nb: ['non'], nn: ['non'] };
// round 2, R2 (rule R8): prefixes a form can carry in front of a word known elsewhere (folded spellings)
const PREFIXES = {
  ang: ['ge', 'for', 'be', 'on', 'of', 'ofer', 'under', 'with', 'mis', 'un', 'to', 'a'],
  enm: ['y', 'i', 'for', 'be', 'a'],
  'gmw-pro': ['ga', 'fra', 'bi', 'uz', 'and', 'ana'],
  'gem-pro': ['ga', 'fra', 'bi', 'uz', 'anda', 'ana'],
};
export const fold =(s) => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/^\*/, '').replace(/[-‐()]/g, '').replace(/æ/g, 'ae').replace(/þ|ð/g, 'th').trim();
// a verb's citation ending is not part of its stem (Old English specan / sprecan, Old French governer / governe)
const STEM_END = { ang: /(?:ian|an|ien|on)$/, enm: /(?:ien|en|e)$/, fro: /(?:ier|er|ir|re|oir)$/, xno: /(?:ier|er|ir|re)$/, frm: /(?:er|ir|re)$/, fr: /(?:er|ir|re)$/, non: /(?:a)$/, gml: /(?:en)$/, dum: /(?:en)$/,
  // (round 2, R1: a Latin verb is cited as claudere or claudō: one stem)
  la: /(?:ere|are|ire|o|or)$/ };
export const stem = (lang, f) => { const x = fold(f); const re = STEM_END[lang]; return re ? x.replace(re, '') : x; };
// (round 2, R3: "usually taken to be", "thought to be", "believed to" are hedges too: speak < earlier sprecan)
const HEDGE = /\b(?:probably|perhaps|possibly|maybe|uncertain|likely|presumably|apparently|supposedly|usually taken|generally taken|thought to be|believed to|may be|might be|conjectur\w*|speculat\w*)\b/i;
// words a "(see X)" or "+ X" may name that are never base words
const NOT_BASE = new Set(['above', 'below', 'there', 'here', 'also', 'etymology', 'usage', 'notes', 'further', 'more', 'the', 'and']);

/**
 * @param out    word -> entry (hop list, note, compound or { s: [...] }); changed in place
 * @param ctx    { langs, lemmas, textOf(word) -> etymology prose, isWord(word), langNames: [[name, code]] longest first }
 * @returns { log: string[], continued: Map<word, rule> }
 */
export function continueChains(out, ctx) {
  const { langs, lemmas, textOf } = ctx;
  const yearOf = (c) => (langs[c] ? langs[c].year : 9999);
  const chainsOfV = (v) => (Array.isArray(v) ? [v] : v && Array.isArray(v.s) ? v.s.filter((s) => Array.isArray(s.e)).map((s) => s.e) : []);
  const primary = (w) => { const v = out[w] ?? out[lemmas[w]]; if (v && Array.isArray(v.s)) { const s0 = v.s.find((s) => Array.isArray(s.e)); return s0 ? s0.e : null; } return Array.isArray(v) ? v : null; };
  const LN = (ctx.langNames || []).map(([n]) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const codeOf = new Map(ctx.langNames || []);
  // the next "from <Language> <form>" within a couple of sentences (speak: "specan. This is usually taken to be
  // an irregular alteration of earlier sprecan, from Proto-West Germanic *sprekan, ...")
  const TREE_LINE = LN ? new RegExp(`^(${LN}) (\\S.*)$`, 'u') : null;
  // (Phase 3 build 3: subscript digits belong to the form, *ǵneh₃-, never cut at them)
  const FROM = LN ? new RegExp(`^[^;]{0,220}?\\b(?:from|of) (?:earlier |the )?(${LN}) (\\*?[\\p{L}\\p{M}ʼ'*₀-₉-]+)`, 'u') : null;
  // (words of the sentence read as a form: "from Celtic or ...", "of Anglo-Norman origin")
  const NOT_FORM = /^(?:or|and|origin|origins|the|a|an|word|words|language|languages|source|sources|root|stem|form|forms|unknown|uncertain|descent|stock)$/i;
  /** The steps a text names one after another, each older than the one before; extended by a known chain. */
  const readLine = (text, startLang, lookup) => {
    const steps = []; let rest = text, hd = false, prevLang = startLang;
    for (let n = 0; n < 8; n++) {
      const m = rest.match(FROM);
      if (!m) break;
      const code = codeOf.get(m[1]);
      if (!code || !langs[code]) break;
      // each step is older than the one before; the same language only as an "earlier" form
      const sameOk = code === prevLang && /earlier/.test(m[0]);
      if (!(yearOf(code) < yearOf(prevLang) || sameOk)) break;
      // a different word "compared", "cognate" or "merged" with it is not its ancestor
      // (only the sentence the step is named in counts; "X or cognate Y; both from Z" names Z as the ancestor)
      const lead = rest.slice(0, m.index + m[0].length).split(/[.;]\s/).pop();
      // (Phase 3 build 3: nor is the older word it "displaced": badger, "Displaced earlier brock, from Old English brocc")
      if (/\b(?:Cognate|cognate|Compare|compare|Merged|merged|Doublet|Related|related|whence|See also|[Dd]isplac\w*|[Rr]eplac\w*|[Ss]upplant\w*|[Ss]upersed\w*|on (?:the )?model of|modell?ed (?:on|after)|by analogy (?:with|to))\b/.test(lead) && !/\bboth from (?:the )?\S/.test(lead)) break;
      // a blend or an influence names two sources, a list starts on a new line: not one line of ancestors
      // (broil: "a blend of two Old French verbs: bruir, from Frankish *brōjan; usler, from Latin ustulō")
      // (Phase 3 build 3: a new paragraph that itself starts "Probably from <Language>" goes on with the same
      // word's history, hedged: she < Middle English sche, "Probably from Old English hēo")
      if (/\bblend|\binfluenc|\bcontaminat|\n(?!(?:(?:Probably|Possibly|Perhaps|Likely) )?[Ff]rom (?:the )?$)|\bor (?:from|of)\b/i.test(m[0].slice(0, m[0].length - m[2].length - m[1].length - 1))) break;
      hd = hd || HEDGE.test(rest.slice(0, m.index + m[0].length - m[2].length));
      const form = m[2].replace(/[,.;:]+$/, '');
      // (Phase 3 build 3: never a filler word, and never the first part of "X + Y": entretenir is not from
      // Latin inter, but from inter + teneō)
      if (NOT_FORM.test(form) || /^\s*(?:\([^)]*\)\s*)?(?:“[^”]*”\s*)?(?:\([^)]*\)\s*)?\+/.test(rest.slice(m.index + m[0].length))) break;
      // (Proto-Indo-European is the parent of every family here, never a lender)
      const rel = langs[code].family === langs[prevLang]?.family || code === 'ine-pro' ? 'inh' : 'bor';
      steps.push([code, form, rel + (hd ? '?' : '')]);
      prevLang = code;
      rest = rest.slice(m.index + m[0].length);
    }
    const own = steps.length;
    let src = null;
    if (steps.length) {
      // a known chain for the last of those forms carries on further
      const lastS = steps[steps.length - 1];
      const more = lookup(lastS[0], lastS[1]);
      if (more) { src = more.src; for (const h of more.cont) if (yearOf(h[0]) <= yearOf(lastS[0]) && fold(h[1]) !== fold(lastS[1])) steps.push([...h]); }
    }
    return { steps, hd, own, src };
  };
  // ---------- Milestone 1, "never confidently wrong": the text-support rule ----------
  // A step added by a continuation is kept only when
  //   (1) the word's own entry text names that form (the etymology tree alone does not count), or
  //   (2) the entry points to the word the history continues through: it names the English base word (R2), the
  //       word contains the word whose prefixed form it ends in (R8), its text names the English word whose chain
  //       has the very same step ("see car", "whence English potent", "a development of quit"), or it names the
  //       exact form of another meaning of the same spelling ("deverbal from costen"). That word's chain has
  //       passed this same rule with its own text.
  // Everything else is cut at the first step the text does not name: stopping early beats being wrong
  // (perfect: Latin facere, never "< fere" copied from feasible; group: Italian gruppo, never the tree's *cruppus).
  const TREE_BLOCK = /Etymology tree\n[\s\S]*?\nEnglish [^\n]*\n/g;
  const ownProse = new Map(); // chain (array) -> the text that may support its steps
  const foldedProse = new Map(); // that text, folded once
  const proseOf = (w, ch) => { let p = ownProse.get(ch); if (p === undefined) { p = String(textOf(w, ch) || '').replace(TREE_BLOCK, ' '); ownProse.set(ch, p); } return p; };
  const foldText = (p) => { let f = foldedProse.get(p); if (f === undefined) { f = fold(p); foldedProse.set(p, f); } return f; };
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** Is this form named in the (folded) text, as a whole word? */
  const namedIn = (folded, form) => { const f = fold(form); return f.length >= 1 && new RegExp(`(?<![\\p{L}\\p{M}])${escRe(f)}(?![\\p{L}\\p{M}])`, 'u').test(folded); };
  const BY_BASE = /^R2 base word |^R8 /;
  // an English word counts as named by the entry only outside quoted glosses (“of man, human” does not name man)
  const unquoted = new Map();
  const namesWord = (prose, word) => { if (word.length < 3) return false; let u = unquoted.get(prose); if (u === undefined) { u = fold(prose.replace(/“[^”]*”|"[^"]*"/g, ' ')); unquoted.set(prose, u); } return namedIn(u, word); };
  /** The steps of `steps` the text supports, from the first on; a step named after a hedge is marked uncertain. */
  const supportedSteps = (prose, steps) => {
    const folded = foldText(prose);
    const keep = [];
    for (const h of steps) {
      if (!namedIn(folded, h[1])) break;
      const x = [...h];
      const pos = prose.indexOf(String(h[1]).replace(/^\*/, ''));
      if (pos >= 0 && HEDGE.test(prose.slice(Math.max(0, pos - 90), pos)) && !String(x[2]).includes('?')) x[2] = String(x[2]) + '?';
      keep.push(x);
    }
    return keep;
  };
  const log = [];
  const continued = new Map();
  const cutLog = [];
  for (let pass = 0; pass < 3; pass++) {
    // index: language + form (and language + stem) -> the longest known continuation after that step
    const idx = new Map(), idxStem = new Map();
    const put = (m, k, cont, owner, src) => { const o = m.get(k); if (!o || cont.length > o.cont.length) m.set(k, { cont, owner, src }); };
    for (const [w, v] of Object.entries(out)) for (const ch of chainsOfV(v)) for (let i = 0; i < ch.length - 1; i++) {
      const h = ch[i];
      if (!h || !h[1] || fold(h[1]).length < 2) continue;
      put(idx, h[0] + ':' + fold(h[1]), ch.slice(i + 1), w, ch);
      const st = stem(h[0], h[1]);
      if (st.length >= 4) put(idxStem, h[0] + ':' + st, ch.slice(i + 1), w, ch);
    }
    // (a two-letter form only matches exactly, in the same language: Old English tō, ān)
    // (Phase 3 build 3: and only in the stages of English and the proto-languages: French de "of" is not the
    // de of a place name's chain, Lynchburg)
    const lookup = (lang, form) => { if (fold(form).length < 2 || (fold(form).length < 3 && !(ENGLISH_STAGE.has(lang) || /-pro$/.test(lang)))) return null; return idx.get(lang + ':' + fold(form)) || (stem(lang, form).length >= 4 ? idxStem.get(lang + ':' + stem(lang, form)) : null); };
    let changed = 0;
    // the steps of a continuation that are older than the last step (and not already in the chain)
    const older = (ch, cont, last, sameOk = false) => {
      const y = yearOf(last[0]);
      const k = cont.findIndex((h) => yearOf(h[0]) <= y && !(h[0] === last[0] && fold(h[1]) === fold(last[1])));
      if (k < 0) return [];
      const c = cont.slice(k);
      // (round 2, R3: a continuation that starts with another word of the same language is that word's history,
      // not this one's: could < cunnan is not < cunnung "knowledge"; those is not < though; each is not < ōþer)
      // (only for the stages of English, where such a step was always another word; in Latin and Greek a verb
      // with a prefix comes from the simple verb, conclūdō < claudō, and that step is kept)
      if (!sameOk && c[0][0] === last[0] && ENGLISH_STAGE.has(last[0]) && fold(c[0][1]) !== fold(last[1])) return [];
      if (c.some((h) => yearOf(h[0]) > y)) return [];
      if (c.some((h) => ch.some((g) => g[0] === h[0] && fold(g[1]) === fold(h[1])))) return [];
      // never a prefix or suffix as an ancestor (ambivalence: German Ambivalenz is not "from Latin ambi-")
      if (c.some((h) => !String(h[2]).startsWith('root') && isHyphenAffix(String(h[1])))) return [];
      // and never a cut-off form (atelier: "*h" read from "*h₂...")
      if (c.some((h) => fold(h[1]).replace(/[^\p{L}]/gu, '').length < 2)) return [];
      return c;
    };
    for (const [w, v] of Object.entries(out)) {
      const list = Array.isArray(v) ? [{ e: v, set: (e) => { out[w] = e; } }] : v && Array.isArray(v.s) ? v.s.filter((s) => Array.isArray(s.e)).map((s) => ({ e: s.e, set: (e) => { s.e = e; }, sense: s })) : [];
      for (const it of list) {
        const ch = it.e;
        if (!ch.length) continue;
        const last = ch[ch.length - 1];
        if (String(last[2]).includes('cal') || last[0] === 'ine-pro') continue;
        // planner's review round 2, R1: a chain ending in ANY language takes the continuation another chain
        // already has for the same step (Latin sedeō < PIE *sed-); the other rules only for the usual stops
        const anyLang = !STOP_LANGS.has(last[0]);
        const t = textOf(w, ch) || '';
        const bareLast = String(last[1]).replace(/^\*/, '');
        const at = bareLast.length >= 2 ? t.indexOf(bareLast) : -1;
        const after = at >= 0 ? t.slice(at + bareLast.length, at + bareLast.length + 400) : '';
        let cont = null, rule = '', hedge = false, srcCh = null, ownN = 0; // ownN: steps read from this word's own text
        let baseProse = ''; // the base word's text, when the continuation goes through a named base word
        const tryC = (c, r, hd = false, src = null, sister = null) => {
          if (cont) return;
          const o = older(ch, c, last, r.startsWith('R5') || r.startsWith('R8') || r.startsWith('R9'));
          if (!o.length) return;
          // the text-support rule (see above): by a named base word the base's own chain stands; otherwise
          // only the steps this word's own text names
          let kept = o, bp = '';
          const owner = (r.match(/base word (\S+)/) || r.match(/as in (\S+?)\)?$/) || [])[1];
          // (the named word is never just the last form's own spelling: wholly, "Middle English holly", is not holly the tree)
          // (so where the two are spelled alike, the word must be named apart from "<Language> <form>": quite, "a
          // development of quit", is named; holly is not)
          const alike = owner && fold(owner) === fold(last[1]);
          // (the stored text also carries the templates' own "enm holly" / "enm:holly")
          const proseForOwner = alike ? [`${langs[last[0]]?.name} ${last[1]}`, `${last[0]} ${last[1]}`, `${last[0]}:${last[1]}`].reduce((p, x) => p.split(x).join(' '), proseOf(w, ch)) : proseOf(w, ch);
          if (BY_BASE.test(r) || (owner && owner !== w && src && namesWord(proseForOwner, owner))) {
            bp = owner && src ? proseOf(owner, src) : '';
          } else if (sister) {
            bp = proseOf(w, sister);
          } else {
            kept = supportedSteps(proseOf(w, ch), o);
            if (kept.length < o.length) cutLog.push(`${w}: ${last[0]} ${last[1]} -> ${o.slice(0, kept.length).map((h) => h[1]).join(' < ') || '(nothing)'} | not in the text: ${o.slice(kept.length).map((h) => h[0] + ' ' + h[1]).join(' < ')}  [${r}]`);
          }
          if (kept.length) { cont = kept; rule = r; hedge = hd; srcCh = src; baseProse = bp; }
        };
        // R1
        // (Phase 3 build 3: a reconstructed Old or Middle English form, hey < *hē "interjection", is not the attested
        // word of the same spelling, hē "he")
        const hit = ENGLISH_STAGE.has(last[0]) && String(last[1]).startsWith('*') ? null : lookup(last[0], last[1]);
        if (hit && hit.owner !== w) tryC(hit.cont, `R1 same form as in ${hit.owner}`, false, hit.src);
        if (anyLang && !cont) continue;
        // R3
        if (it.sense) {
          const st = stem(last[0], last[1]);
          for (const s of v.s) {
            if (cont || s === it.sense || !Array.isArray(s.e) || st.length < 3) continue;
            // the same language, or another stage of the same family (Middle French questionner, Old French question);
            // the same stem: five letters alike, or one stem the start of the other (hopa, hopian)
            const fam = (c) => langs[c]?.family;
            const alike = (a, b) => a.slice(0, 5) === b.slice(0, 5) || (Math.min(a.length, b.length) >= 3 && (a.startsWith(b) || b.startsWith(a)));
            // (round 2, R3: "another stage" means an earlier stage of the same language line, Middle French <
            // Old French, Middle English < Old English; never a sister language of the same family: the deer
            // buck, Middle English bukke, is not from Middle Low German bucken; the wake of a ship, Middle Dutch
            // wake, is not from Old English wacan)
            void fam;
            const i = s.e.findIndex((h) => (h[0] === last[0] || (EARLIER[last[0]]?.includes(h[0]) && yearOf(h[0]) <= yearOf(last[0]))) && alike(stem(h[0], h[1]), st));
            // (text-support rule: the other meaning's line stands only when it has this very form, the one this
            // entry's text names: cost the noun, "deverbal from costen"; never a look-alike, rock / roccian)
            const exact = i >= 0 && s.e[i][0] === last[0] && fold(s.e[i][1]) === fold(last[1]);
            if (i >= 0 && i < s.e.length - 1) tryC(s.e.slice(i + 1), `R3 sister meaning "${s.l}"`, false, s.e, exact ? s.e : null);
          }
        }
        // R5: the text goes on from the last form: "..., from <Language> <form>, from <Language> <form> ..."
        if (!cont && FROM && after) {
          const { steps, hd, own, src } = readLine(after, last[0], lookup);
          if (steps.length) { tryC(steps, 'R5 the entry goes on', hd, src); ownN = own; }
        }
        // R7: a second source named on a step ("and Middle English clos, from Old French clos, from Latin
        // clausus ...") that goes further back than the main line: the fuller line is drawn, the other is named
        if (!cont && FROM) for (let j = 1; j < ch.length && !cont; j++) {
          const also = String(ch[j][6] || '');
          const m0 = also.match(new RegExp(`^(?:and|or|partly) (?:from )?(?:the )?(${LN}) (\\*?[\\p{L}\\p{M}ʼ'*-]+)`, 'u'));
          if (!m0 || !codeOf.get(m0[1])) continue;
          const first = [codeOf.get(m0[1]), m0[2].replace(/[,.;:]+$/, ''), 'inh'];
          const { steps } = readLine(also.slice(m0[0].length), first[0], lookup);
          // (text-support rule: only the steps this word's own text, or the second source's own words, name)
          const line = [first, ...supportedSteps(proseOf(w, ch) + ' ' + also, steps)].filter((h) => yearOf(h[0]) <= yearOf(ch[j - 1][0]) && !(h[0] === ch[j - 1][0] && fold(h[1]) === fold(ch[j - 1][1])));
          if (line.length < 2 || yearOf(line[line.length - 1][0]) >= yearOf(last[0])) continue;
          const named = `and ${langs[ch[j][0]].name} ${ch.slice(j).map((h) => h[1]).join(', ')}`;
          line[0] = [...line[0], null, null, null, named];
          line[0][2] = langs[line[0][0]].family === langs[ch[j - 1][0]]?.family ? 'inh' : 'bor';
          const nc = [...ch.slice(0, j), ...line];
          ownProse.set(nc, proseOf(w, ch));
          it.set(nc);
          if (ctx.onSet) ctx.onSet(w, ch, nc, null);
          continued.set(w, 'R7 fuller second source');
          log.push(`${w}: ${ch.slice(j).map((h) => h[0] + ' ' + h[1]).join(' < ')} => ${line.map((h) => h[0] + ' ' + h[1]).join(' < ')}  [R7 fuller second source]`);
          changed++;
          cont = 'done';
        }
        if (cont === 'done') continue;
        // R4: the last step is a compound of known forms: continue with the head
        if (!cont) {
          const PARTS = /(?:from|of) ([\p{L}\p{M}*]+)(?: \([^)]*\))?(?: “[^”]*”)? \+ ([\p{L}\p{M}*]+)/u;
          // (round 2, R3: only the step's own text: the entry text after it may describe another step, as in
          // about < ūtan, where "būtan" belongs to the step before)
          const m = String(last[6] || '').match(PARTS);
          if (m) { const head = lookup(last[0], m[2]); if (head) tryC(head.cont, `R4 head ${m[2]} (as in ${head.owner})`, false, head.src); }
        }
        // R6: a form of the same language named right after the last form ("past participle of veoir")
        if (!cont && after) {
          const win = after.slice(0, 160).split(/[.;]/)[0];
          for (const m of win.matchAll(/\b(?:participle|variant|form|stem|infinitive|preterite|derivative|alteration|frequentative|use) of (?:the )?(?:preposition |adverb |adjective |verb |noun )?(\*?[\p{Ll}\p{M}]{2,})/gu)) {
            const h = lookup(last[0], m[1]);
            if (h && h.owner !== w) { tryC(h.cont, `R6 named form ${m[1]} (as in ${h.owner})`, false, h.src); if (cont) break; }
          }
        }
        // R9 (round 2, R3): the entry's own etymology tree names the older forms in a straight line above the last
        // step (buck the deer: Middle English bukke < Old English bucca < Proto-West Germanic *bukkō < ...); read
        // upwards while each line is an older or the same language and not an affix (a branch starts there)
        if (!cont && TREE_LINE) {
          const tm = t.match(/Etymology tree\n([\s\S]*?)\nEnglish [^\n]*\n/);
          if (tm) {
            const lines = tm[1].split('\n').map((l) => l.match(TREE_LINE)).map((m) => (m ? [codeOf.get(m[1]), m[2].trim()] : null));
            // (Phase 3 build 3: a line of two parts, "Anglo-Norman an croizbor.", is matched by its last part, whose
            // own line is the branch right above it: across < croiz < Old French crois < Latin crux)
            const MARK = /(?:s?l?bor|ubor|der|inh|cal|bf|psm)\.\??$/;
            const k = lines.findIndex((x) => x && x[0] === last[0] && (fold(x[1]) === fold(last[1]) || fold(x[1].replace(MARK, '').split(/\s+/).pop()) === fold(last[1])));
            if (k > 0) {
              const steps = [];
              let prev = last[0];
              for (let i = k - 1; i >= 0; i--) {
                const x = lines[i];
                // (one of two spellings given, "*kruks /*krukis": the first)
                if (x && /^\S+ \/\S+$/.test(x[1])) x[1] = x[1].split(' ')[0];
                // (a line carrying a relation mark, "Gunnhildrder.", "assistōlbor.", "*(s)ker-der.?", is a derivation
                // or a branch, not a plain inheritance: the straight line ends there)
                if (!x || !x[0] || !langs[x[0]] || isHyphenAffix(x[1]) || yearOf(x[0]) > yearOf(prev) || /[a-z]\.\??$/.test(x[1]) || /\s/.test(x[1])) break;
                // (a line in the same language as the last step is a part of it, taken only when the text names it as
                // the last part, "on + bufan" for ābufan; never the second word of a phrase, yes < ġīese < sīe "be")
                if (!steps.length && x[0] === last[0] && !fold(t).includes('+ ' + fold(x[1]))) break;
                // (Phase 3 build 3, lean judging: a tree step the entry's own words never name is drawn uncertain,
                // group < *cruppus?; so is one the words name after a hedge, risk < *resecum "perhaps")
                const prose = t.replace(/Etymology tree\n[\s\S]*?\nEnglish [^\n]*\n/g, '');
                const pos = prose.indexOf(x[1].replace(/^\*/, ''));
                const hedged = pos < 0 || HEDGE.test(prose.slice(Math.max(0, pos - 90), pos));
                steps.push([x[0], x[1], (langs[x[0]].family === langs[prev]?.family || x[0] === 'ine-pro' ? 'inh' : 'bor') + (hedged ? '?' : '')]);
                if (x[0] === 'ine-pro') break; // (one Proto-Indo-European step: the line above it is a root's root)
                prev = x[0];
              }
              if (steps.length) tryC(steps, 'R9 the entry\'s etymology tree', false, null);
            }
          }
        }
        // R10 (Phase 3 build 3): "Possible ancestor or cognate languages include Wolof banaana": that form, uncertain
        if (!cont && LN) {
          const pm = t.match(new RegExp(`\\b[Pp]ossible (?:ancestor|source)s?\\b[^.]{0,60}?\\binclude (${LN}) (\\*?[\\p{L}\\p{M}ʼ'*-]+)`, 'u'));
          const code = pm && codeOf.get(pm[1]);
          if (code && langs[code] && yearOf(code) <= yearOf(last[0])) tryC([[code, pm[2].replace(/[,.;:]+$/, ''), 'bor?']], 'R10 possible ancestor', true, null);
        }
        // R5 again (Phase 3 build 3): the stored text can hold the first paragraph twice, the short prose and the
        // whole entry; each later place the last step is named WITH its language is tried too ("Middle English sche
        // ... Probably from Old English hēo"); a bare later mention is often another word (Maninkakan banana)
        for (let p = at, n = 0; !cont && FROM && p >= 0 && n < 3; n++) {
          p = t.indexOf(bareLast, p + bareLast.length);
          if (p < 0) break;
          const nm = (langs[last[0]]?.name || '\u0000') + ' ';
          if (t.slice(Math.max(0, p - nm.length - 1), p).replace(/\*$/, '').slice(-nm.length) !== nm) continue;
          const { steps, hd, own, src } = readLine(t.slice(p + bareLast.length, p + bareLast.length + 400), last[0], lookup);
          if (steps.length) { tryC(steps, 'R5 the entry goes on', hd, src); ownN = own; }
        }
        // R2 (Phase 3 build 3): an inflected word (could, of can) whose last step is a form of the same verb as a step
        // of its base word's line in that language (Old English cunnan, cann: same consonants) goes on along that line
        if (!cont) {
          const lem = String(lemmas[w] ?? '').split('#')[0];
          const bc = lem && lem !== w ? primary(lem) : null;
          const skel = (h) => stem(h[0], h[1]).replace(/[aeiouy]/g, '');
          if (bc && skel(last).length >= 2) {
            const j = bc.findIndex((h) => h[0] === last[0] && skel(h) === skel(last));
            if (j >= 0 && j < bc.length - 1) tryC(bc.slice(j + 1), `R2 base word ${lem} (inflection)`, false, bc);
          }
        }
        // R2: the English base word
        if (!cont) {
          const bases = [];
          for (const [re, strict] of [[/\bMorphologically,? ([a-z]+) \+/g, 0], [/\bMore at ([a-z]+)\b/g, 0],[/\bequivalent to ([a-z]+) \+/g, 0], [/\bcorresponding to ([a-z]+) \+/g, 0], [/\bsurface analysis,? ([a-z]+) \+/g, 0], [/\+ ([a-z]{3,})\b(?![-‐])/g, 1], [/\(see ([a-z]+)\)/g, 1], [/\bfrom ([a-z]{3,}) \+ -/g, 1]]) for (const m of t.matchAll(re)) bases.push([m[1], strict]);
          for (const [b, strict] of bases) {
            if (cont || b === w || lemmas[w] === b || NOT_BASE.has(b) || !ctx.isWord(b)) continue;
            // a word named loosely must be part of the word and a common word itself (offer is not of + fer)
            if (strict && (!w.includes(b.replace(/e$/, '')) || (ctx.rank && !(ctx.rank(b) < 20000)))) continue;
            const bc = primary(b);
            if (!bc) continue;
            // the base must carry the same last step (solely ends in Old English sole: the base sole must
            // have that step too, not Latin solium of the other sole); a modern English last step is the word itself
            if (last[0] === 'en') { tryC(bc, `R2 base word ${b}`, false, bc); continue; }
            const k = bc.findIndex((h) => h[0] === last[0] && fold(h[1]) === fold(last[1]));
            if (k >= 0 && k < bc.length - 1) { tryC(bc.slice(k + 1), `R2 base word ${b}`, false, bc); continue; }
            // otherwise only within the same family (darkness: Middle English derknesse, then the base's Old
            // English deorc), never across it (Svalbard: Old Norse, not the Vulgar Latin of bar)
            const o = older(ch, bc, last);
            // (Phase 3 build 3: and only into the same language or one of its ancestors, never a sister language:
            // badger, Old English brocc, is not continued by badge's Old Saxon bāg)
            if (o.length && langs[o[0][0]]?.family && langs[o[0][0]].family === langs[last[0]]?.family && (o[0][0] === last[0] || ctx.isAncestor?.(o[0][0], last[0]))) { tryC(bc, `R2 base word ${b}`, false, bc); continue; }
            // (round 2, R2: a word made from the base plus an affix in another language, French national = nation
            // + -al: the base's history from its first step in that language's family, English steps skipped)
            const j = bc.findIndex((h) => !ENGLISH_STAGE.has(h[0]) && langs[h[0]]?.family && langs[h[0]].family === langs[last[0]]?.family);
            if (j > 0 && /\b(?:from|corresponding to|equivalent to|analysis,?) [a-z]{3,} \+ -/.test(t)) tryC(bc.slice(j), `R2 base word ${b} + affix`, false, bc);
          }
        }
        // R8 (round 2, R2): a last form that is a prefix + a form known in another chain of the same language
        // (Old English ġebēon = ġe- + bēon, as in be; Proto-West Germanic *fragetan = *fra- + *getan): that
        // form's history, the prefix named on the step
        if (!cont && PREFIXES[last[0]]) {
          const f = fold(last[1]);
          for (const p of PREFIXES[last[0]]) {
            if (!f.startsWith(p) || f.length - p.length < 3) continue;
            const rest = (String(last[1]).startsWith('*') ? '*' : '') + f.slice(p.length);
            const h = lookup(last[0], rest);
            // (only when the word itself contains that word: been / be, forget / get; never bear < be- + ran)
            const whole = String(lemmas[w] ?? w).split('#')[0];
            if (h && h.owner !== w && h.owner.length >= 2 && (whole.includes(h.owner) || w.includes(h.owner))) {
              const base = h.src.find((x) => x[0] === last[0] && fold(x[1]) === fold(rest));
              tryC([...(base ? [[base[0], base[1], 'root', `${p}- + ${base[1].replace(/^\*/, '')}`]] : []), ...h.cont], `R8 prefix ${p}- + ${rest} (as in ${h.owner})`, false, h.src);
              if (cont) break;
            }
          }
        }
        if (!cont) continue;
        const add = cont.map((h) => { const x = [...h]; if (hedge && !String(x[2]).includes('?')) x[2] = String(x[2]) + '?'; return x; });
        // the first added step is inherited when its language is an ancestor of the last one's (Old French < Latin)
        if (ctx.isAncestor && ctx.isAncestor(add[0][0], last[0])) add[0][2] = String(add[0][2]).replace(/^bor/, 'inh');
        // a step into a reconstructed language that skips stages (Middle English big, from Proto-Germanic
        // *bugja-) is marked "~" (steps skipped), as everywhere else in the data
        for (let i = 0; i < add.length; i++) {
          const prev = langs[(i ? add[i - 1] : last)[0]], L = langs[add[i][0]];
          if (!prev || !L || prev.recon || !(prev.from >= 500) || !(L.recon && /^Proto-/.test(L.name)) || /~|root/.test(String(add[i][2]))) continue;
          let c = prev.parent, near = false;
          for (let k = 0; c && k < 2; k++) { if (c === add[i][0]) near = true; c = langs[c]?.parent; }
          if (!near) add[i][2] = String(add[i][2]).replace(/^(inh|bor|cal)/, '$1~');
        }
        const owner = (rule.match(/(?:as in|base word) (\S+?)\)?$/) || [])[1] || null;
        const nc = [...ch, ...add];
        // what may support a later continuation of this chain: its own text, and a named base word's
        ownProse.set(nc, proseOf(w, ch) + (baseProse ? ' ' + baseProse : ''));
        it.set(nc);
        if (ctx.onSet) ctx.onSet(w, ch, nc, owner, srcCh, rule.startsWith('R5') ? ownN : 0);
        continued.set(w, rule);
        log.push(`${w}: ${last[0]} ${last[1]} -> ${add.map((h) => h[0] + ' ' + h[1]).join(' < ')}  [${rule}]`);
        changed++;
      }
    }
    if (!changed) break;
  }
  return { log, continued, cutLog };
}
