// Rule: a chain may never step to a prefix or suffix as if it were the word's ancestor.
// When Wiktionary breaks an older form into parts ("from ex- + wardare"), only the root part is
// a real ancestor. Edges carry the id of their breakdown group (6th field, set in index.mjs).

// Common prefixes that the dataset often stores without their hyphen (Latin "ex", Greek "ἐκ").
const BARE_PREFIXES = new Set([
  // Latin and Romance
  'a', 'ab', 'abs', 'ad', 'ante', 'bene', 'circum', 'com', 'con', 'contra', 'cum', 'de', 'dis', 'e', 'en', 'entre',
  'es', 'ex', 'extra', 'in', 'inter', 'intra', 'male', 'ob', 'par', 'per', 'post', 'prae', 'pre', 'pro', 're',
  'retro', 'se', 'sub', 'super', 'supra', 'sur', 'trans', 'ultra',
  // Greek
  'ἀμφί', 'ἀνά', 'ἀντί', 'ἀπό', 'διά', 'ἐκ', 'ἐξ', 'ἐν', 'ἐπί', 'κατά', 'μετά', 'παρά', 'περί', 'πρό', 'πρός', 'σύν',
  'ὑπέρ', 'ὑπό', 'εὖ', 'ἀ', 'ἀν',
  // Germanic
  'be', 'bi', 'for', 'fore', 'ge', 'mis', 'ofer', 'on', 'to', 'un', 'under', 'up', 'ūt', 'wiþ', 'ā', 'and', 'ymb',
]);

/** True when the term is written as a prefix or suffix ("ex-", "-tiō"); reconstructed roots
 *  written with a trailing hyphen (PIE *bʰer-) are not affixes. */
export function isHyphenAffix(term) {
  const t = term.trim();
  const recon = t.startsWith('*');
  const bare = t.replace(/^\*/, '');
  return bare.startsWith('-') || (bare.endsWith('-') && !recon);
}

/** True when a term is a prefix/suffix rather than a word that could be an ancestor. */
export function isAffixTerm(term) {
  const recon = term.trim().startsWith('*');
  const t = term.replace(/^\*/, '').trim();
  if (!t) return true;
  if (t.startsWith('-')) return true; // suffix
  // a trailing hyphen marks a prefix, except on reconstructed roots (PIE *bʰer- is a root, not a prefix)
  if (t.endsWith('-') && !recon) return true;
  return BARE_PREFIXES.has(t.toLowerCase());
}

const CHAIN = new Set(['inh', 'bor', 'der']);
/** Returns the indexes of edges that must not be followed: every part of a breakdown group
 *  except its root (the last part that is not an affix and is recorded as an ancestor, not just
 *  "related"). A group with no such part is skipped entirely. */
export function affixSkips(edges) {
  const groups = new Map();
  edges.forEach((e, i) => {
    if (!e[5]) return;
    if (!groups.has(e[5])) groups.set(e[5], []);
    groups.get(e[5]).push(i);
  });
  const skip = new Set();
  for (const idx of groups.values()) {
    const roots = idx.filter((i) => CHAIN.has(String(edges[i][0])) && !isAffixTerm(String(edges[i][3])));
    const keep = roots.length ? roots[roots.length - 1] : -1;
    for (const i of idx) if (i !== keep) skip.add(i);
  }
  return skip;
}

const plain = (t) => t.replace(/^\*/, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** True when `word` begins with the bare prefix `affix` and is clearly longer (excambiāre / ex). */
export function startsWithAffix(word, affix) {
  const w = plain(word), a = plain(affix);
  return w.length >= a.length + 3 && w.startsWith(a);
}
