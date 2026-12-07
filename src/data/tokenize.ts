import type { Token } from './types';

export const MAX_WORDS = 20;
export const MAX_CHARS = 140;

const CONTRACTIONS: Record<string, string> = {
  "n't": 'not',
  "'re": 'are',
  "'m": 'am',
  "'ll": 'will',
  "'ve": 'have',
  "'d": 'would',
};
const SPECIAL: Record<string, [string, string, string]> = {
  // whole word -> [first part text, second part text, second part lookup]
  "won't": ['wo', "n't", 'not'],
  "can't": ['ca', "n't", 'not'],
  "shan't": ['sha', "n't", 'not'],
  "ain't": ['ai', "n't", 'not'],
};
const SPECIAL_FIRST: Record<string, string> = { wo: 'will', ca: 'can', sha: 'shall', ai: 'am' };
/**
 * Phase 3 item 5: contractions typed without the apostrophe (texting: dont, im, cant) are read as the
 * contraction. word -> [letters in the first part, first lookup, second lookup, a real word with the same
 * spelling (cant, wont, ill) that the word card offers instead]. Spellings that are common words in their
 * own right (well, were, wed, shell, its, hell) are left alone. ill is split only at the start of a clause.
 */
const NO_APOSTROPHE: Record<string, [number, string, string, string?]> = {
  dont: [2, 'do', 'not'], didnt: [3, 'did', 'not'], doesnt: [4, 'does', 'not'], isnt: [2, 'is', 'not'],
  wasnt: [3, 'was', 'not'], arent: [3, 'are', 'not'], werent: [4, 'were', 'not'], havent: [4, 'have', 'not'],
  hasnt: [3, 'has', 'not'], hadnt: [3, 'had', 'not'], couldnt: [5, 'could', 'not'], wouldnt: [5, 'would', 'not'],
  shouldnt: [6, 'should', 'not'], mustnt: [4, 'must', 'not'], cant: [2, 'can', 'not', 'cant'], wont: [2, 'will', 'not', 'wont'],
  im: [1, 'i', 'am'], ive: [1, 'i', 'have'], ill: [1, 'i', 'will', 'ill'], youre: [3, 'you', 'are'], theyre: [4, 'they', 'are'],
  youve: [3, 'you', 'have'], weve: [2, 'we', 'have'], theyve: [4, 'they', 'have'], youll: [3, 'you', 'will'], theyll: [4, 'they', 'will'],
  thats: [4, 'that', 'is'], whats: [4, 'what', 'is'], hes: [2, 'he', 'is'], shes: [3, 'she', 'is'], theres: [5, 'there', 'is'], lets: [3, 'let', 'us'],
};
/** pronouns etc. where 's means "is" (or "us" in let's), not a possessive */
const S_IS = new Set(['it', 'that', 'what', 'he', 'she', 'there', 'here', 'who', 'where', 'how', 'when', 'why', 'this']);

/**
 * Splits a sentence into tokens. Words keep their typed text for display and get a lowercased
 * lookup form; contractions become two tokens ("don't" -> do + n't→not), possessive 's is
 * stripped (children's -> children), hyphenated words split, numbers and punctuation get no lookup.
 */
export function tokenize(input: string): Token[] {
  // the visitor's own text (Phase 2 item 13) is shown exactly as typed; `text` is the same string with
  // apostrophes made plain, for splitting and lookup only (one character for one, so positions agree)
  const orig = input.normalize('NFC').slice(0, MAX_CHARS);
  const text = orig.replace(/[‘’ʼ]/g, "'");
  const out: Token[] = [];
  // abbreviations written with dots (U.S., e.g., i.e.) are one token
  const re = /(?:\p{L}\.){2,}|[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*'?|\d[\d.,:]*|[^\s\p{L}\p{M}\d]+/gu;
  let pendingPre = '';
  let words = 0;
  for (const m of text.matchAll(re)) {
    const raw = m[0];
    if (!/[\p{L}\d]/u.test(raw)) {
      const at = m.index ?? 0;
      const spaceBefore = at === 0 || /\s/.test(text[at - 1]);
      const spaceAfter = at + raw.length >= text.length || /\s/.test(text[at + raw.length]);
      // closing punctuation attaches to the word before it
      if (out.length && /^[.,;:!?)\]}»”"…]+$/.test(raw)) out[out.length - 1].post += raw;
      // a symbol standing on its own between spaces ("emojis & selfies", "tea — coffee") keeps its
      // spaces: it becomes a token of its own with no lookup, like a number
      else if (spaceBefore && spaceAfter && out.length) out.push({ text: raw, norm: null, join: false, pre: '', post: '' });
      // anything else (opening quotes and brackets) attaches to the word after it
      else pendingPre += raw;
      continue;
    }
    if (/^\d/.test(raw)) {
      out.push({ text: raw, norm: null, join: false, pre: pendingPre, post: '' });
      pendingPre = '';
      continue;
    }
    if (words >= MAX_WORDS) break;
    if (/^(?:\p{L}\.){2,}$/u.test(raw)) {
      out.push({ text: raw, norm: raw.toLowerCase(), join: false, pre: pendingPre, post: '' });
      pendingPre = '';
      words++;
      continue;
    }
    const parts = raw.split('-');
    const prev = out[out.length - 1];
    const clauseStart = !prev || /[.!?;:,]$/.test(prev.post) || /^["“(]/.test(pendingPre);
    parts.forEach((part, pi) => {
      for (const t of splitWord(part, clauseStart && pi === 0)) {
        out.push({ ...t, join: pi > 0 || t.join, pre: (pi === 0 ? pendingPre : '-') + t.pre, post: t.post });
        pendingPre = '';
      }
    });
    words++;
  }
  if (pendingPre && out.length) out[out.length - 1].post += pendingPre;
  return exactSpacing(out, orig, text);
}

/**
 * Phase 2 item 13: every token's text, the punctuation around it and the space before it are taken from
 * the visitor's own string, so rebuilding the sentence gives back exactly what was typed ("src=x",
 * double spaces, curly apostrophes), while the tokens stay split for lookup.
 */
function exactSpacing(tokens: Token[], orig: string, text: string): Token[] {
  let cur = 0;
  const at: [number, number][] = [];
  for (const t of tokens) {
    const i = text.indexOf(t.text, cur);
    if (i < 0) return tokens; // cannot happen (tokens are pieces of the text, in order); keep the old spacing
    at.push([i, i + t.text.length]);
    cur = i + t.text.length;
  }
  tokens.forEach((t, k) => {
    const [s, e] = at[k];
    t.text = orig.slice(s, e);
    const gap = orig.slice(k === 0 ? 0 : at[k - 1][1], s);
    const m = gap.match(/^(\S*)(\s*)([\s\S]*)$/)!;
    // before the first whitespace: closes the previous word; the whitespace itself; after it: opens this word
    if (k > 0) tokens[k - 1].post = m[2] ? m[1] : '';
    t.pre = k === 0 ? gap.trimStart() : m[2] ? m[3] : m[1];
    t.space = k === 0 ? '' : m[2];
    t.join = k > 0 && !m[2];
  });
  if (tokens.length) tokens[tokens.length - 1].post = orig.slice(at[at.length - 1][1]).trimEnd();
  return tokens;
}

function splitWord(word: string, clauseStart = false): Token[] {
  const lower = word.toLowerCase();
  const na = NO_APOSTROPHE[lower];
  // lets: only "lets go"-style use at the start of a clause; ill: only at the start of a clause
  if (na && (clauseStart || (lower !== 'ill' && lower !== 'lets'))) {
    return [
      { text: word.slice(0, na[0]), norm: na[1], join: false, pre: '', post: '', ...(na[3] ? { alt: na[3] } : {}) },
      { text: word.slice(na[0]), norm: na[2], join: true, pre: '', post: '' },
    ];
  }
  const special = SPECIAL[lower];
  if (special) {
    const first = word.slice(0, special[0].length);
    return [
      { text: first, norm: SPECIAL_FIRST[special[0]], join: false, pre: '', post: '' },
      { text: word.slice(special[0].length), norm: special[2], join: true, pre: '', post: '' },
    ];
  }
  for (const [suf, full] of Object.entries(CONTRACTIONS)) {
    if (lower.endsWith(suf) && lower.length > suf.length) {
      const cut = word.length - suf.length;
      return [
        { text: word.slice(0, cut), norm: lower.slice(0, cut), join: false, pre: '', post: '' },
        { text: word.slice(cut), norm: full, join: true, pre: '', post: '' },
      ];
    }
  }
  if (lower.endsWith("'s") && lower.length > 2) {
    const base = lower.slice(0, -2);
    if (S_IS.has(base) || base === 'let') {
      return [
        { text: word.slice(0, -2), norm: base, join: false, pre: '', post: '' },
        { text: word.slice(-2), norm: base === 'let' ? 'us' : 'is', join: true, pre: '', post: '' },
      ];
    }
    // possessive: keep the 's for display, look up the noun
    return [{ text: word, norm: base, join: false, pre: '', post: '' }];
  }
  if (lower.endsWith("'")) return [{ text: word, norm: lower.slice(0, -1), join: false, pre: '', post: '' }];
  return [{ text: word, norm: lower, join: false, pre: '', post: '' }];
}

/** Rebuilds display text from tokens (used for the atlas sentence and the poster). */
export function joinTokens(tokens: Token[]): string {
  return tokens.map((t, i) => tokenSpace(t, i) + t.pre + t.text + t.post).join('');
}

/** The space shown before a token: as typed when known, else one space between separate words. */
export function tokenSpace(t: Token, i: number): string {
  if (t.space !== undefined) return t.space;
  return i > 0 && !t.join && !t.pre.startsWith('-') ? ' ' : '';
}

export function countWords(input: string): number {
  return (input.match(/[\p{L}\p{M}]+(?:['-][\p{L}\p{M}]+)*/gu) || []).length;
}
