// Phase 3 (PLAN.md P3.2 item 6): validity checks for every shipped chain, run by the data build, which fails
// when a chain breaks a rule and is not whitelisted
// with a written reason (data/check-whitelist.json).
//
//  order      an "inherited" step goes to the parent line of the previous language (Old English < Proto-West
//             Germanic) or to an older word of the same language, never to a sister or a descendant; checked
//             against the ancestry table (parent links in data/languages.json, from Wiktionary's language data)
//  dates      a step is never younger than the step before it (its language's period starts after the earlier
//             one's ends, beyond 150 years of overlap for attested languages)
//  modern     no English or Middle English form after a language that had died before that stage of English
//             began (a modern form inside an ancient section). Words that went out of English and came back
//             (Scots flet < Middle English flet; Japanese anime < English animation) are fine.
//  text       every step's form appears in the etymology text or templates it was read from (accents, *,
//             brackets ignored)
//  form       every form is one clean spelling (no list "felawe,felowe", no leftover markup "Julie>>>>>")
//
// Steps after an English "formed from" step (rel root) come from the base word's own entry and are checked
// against that entry when the base word itself is checked, so only the steps before it are text-checked.
// Middle English steps are chosen as the spelling closest to the headword in scripts/lib/chain.mjs.

const fold = (s) => String(s || '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/^\*/, '').replace(/[()]/g, '').replace(/ȝ/g, 'g').trim();

export function ancestors(code, langs) {
  const out = [];
  let c = langs[code]?.parent;
  for (let i = 0; c && i < 30; i++) { out.push(c); c = langs[c]?.parent; }
  return out;
}

// varieties of one language count as that language (Late, Medieval and Vulgar Latin are Latin)
const mainOf = (c) => (/^la-/.test(c) ? 'la' : c);
/** may an inherited step go from prev to code? (an older word of the same language, or an ancestor) */
export function inheritOk(prev, code, langs) {
  if (code === prev || mainOf(code) === mainOf(prev)) return true;
  return ancestors(prev, langs).map(mainOf).includes(mainOf(code));
}
/** is code a descendant of prev (an inherited step going forward in time)? */
export const isDescendant = (prev, code, langs) => ancestors(code, langs).includes(prev);

/**
 * @param hops   shipped hops [[code, form, rel, gloss?, year?, tr?], …]
 * @param text   the etymology text (and template arguments) the chain was read from ('' when unknown)
 * @returns list of { check, at, detail }
 */
export function validateChain(word, hops, text, langs) {
  const flags = [];
  const T = fold(text).replace(/\s+/g, ' ');
  let prev = 'en';
  let pastRoot = false;
  for (let i = 0; i < hops.length; i++) {
    const [code, form, rawRel] = hops[i];
    const rel = String(rawRel).replace(/[~?]/g, '');
    const ult = String(rawRel).includes('~');
    if (/[,;<>=|]|\d/.test(String(form)) && !/^[\d]/.test(String(form)))
      flags.push({ check: 'form', at: i, detail: `${code}:${form} is not a single clean spelling` });
    if (rel === 'root') { pastRoot = true; prev = 'en'; continue; }
    const L = langs[code], P = langs[prev];
    if (!L) { flags.push({ check: 'order', at: i, detail: `unknown language ${code}` }); continue; }
    if (rel === 'inh' && prev !== 'en' && !inheritOk(prev, code, langs) && !ult)
      flags.push({ check: 'order', at: i, detail: `${prev} -> ${code} marked inherited, but ${code} is not an ancestor of ${prev}` });
    if (rel !== 'cal' && P && i > 0 && prev !== 'en') {
      const slack = !L.recon && !P.recon ? 150 : 0;
      if (L.from > P.to + slack) flags.push({ check: 'dates', at: i, detail: `${code} (${L.from}..${L.to}) is younger than ${prev} (${P.from}..${P.to})` });
    }
    if ((code === 'en' || code === 'enm') && i > 0 && !['en', 'enm', 'ang'].includes(prev) && P && P.to < L.from) flags.push({ check: 'modern', at: i, detail: `${code} ${form} after ${prev}` });
    if (!pastRoot && T && form) {
      const f = fold(form);
      const parts = f.split(/[\s,]+/).filter(Boolean);
      if (!T.includes(f) && !parts.every((p) => T.includes(p))) flags.push({ check: 'text', at: i, detail: `${code}:${form} not in the entry text` });
    }
    prev = code;
  }
  return flags;
}
