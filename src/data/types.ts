/** inh = inherited, bor = borrowed, root = an English base word (movie ← moving), cal = "modelled on"
 *  (a calque or semantic loan: the model is not an ancestor, drawn faint and never used for colour). */
export type Rel = 'inh' | 'bor' | 'root' | 'cal';
/** [langCode, form, relation, gloss?, year?] — as shipped in public/data/words/*.json.
 *  Flags after the relation: "~" = "ultimately": the entry skips the steps in between (drawn dotted);
 *  "?" = uncertain: the entry says "perhaps" or "possibly". Order: "bor~?".
 *  year: a specific date for this word in that language, only when the sources give one (robot: 1920). */
export type RawHop = [string, string, string, (string | null)?, (number | null)?, (string | null)?, string?];
/** A word with no journey: the origin as Wiktionary states it ("Clipping of photograph.").
 *  kind: unknown (origin unknown), imitative, or note (any other stated origin). */
export interface RawNote {
  note: string;
  /** name: a personal name; abbr: an abbreviation (Phase 3 item 8): no journey, left out of the shares */
  kind: 'unknown' | 'imitative' | 'note' | 'name' | 'abbr';
}
/** Phase 3 item 7: a word formed in English from whole words (egg + plant): each part's own journey is drawn. */
export interface RawCompound {
  c: string[];
  /** how the entry states it ("Middle English sum thing, from Old English sum þing") */
  n?: string;
}
/** Phase 3 items 1-4: one everyday meaning of a spelling. l = label, p = part of speech, e = its history, or
 *  v = a base word whose history it shows (left: past tense of leave), c = the capitalised spelling (May). */
export interface RawSense {
  l: string;
  p: string;
  e?: RawEntry;
  v?: string;
  c?: 1;
  /** other parts of speech this meaning's etymology covers, space-separated (fine "a penalty": "verb") */
  o?: string;
}
export interface RawMulti {
  s: RawSense[];
}
export type RawEntry = RawHop[] | 'unknown' | 'imitative' | RawNote | RawCompound | RawMulti;

export interface Lang {
  name: string;
  lat: number;
  lon: number;
  from: number;
  to: number;
  year: number;
  family: string;
  recon: boolean;
}
export type LangTable = Record<string, Lang>;

/** A language family key ('germanic', 'uto-aztecan', …), plus 'unknown' and 'imitative'; names and
 *  colours live in src/ui/families.ts. */
export type FamilyKey = string;

export interface Token {
  /** text as typed (for display) */
  text: string;
  /** lowercased lookup form, or null for punctuation/numbers */
  norm: string | null;
  /** attaches to the previous token without a space (contraction parts, hyphen parts) */
  join: boolean;
  /** text to show before this token (punctuation, hyphen) */
  pre: string;
  /** text to show after this token (punctuation) */
  post: string;
  /** the exact space typed before this token (Phase 2 item 13); undefined for tokens made elsewhere */
  space?: string;
  /** Phase 3 item 5: a contraction typed without its apostrophe that is also a word (cant, wont, ill):
   *  that word, offered in the word card */
  alt?: string;
}

export interface Hop {
  lang: string;
  langName: string;
  form: string;
  /** Latin transliteration of a form in a rare script (Phase 2 item 17), from the entry's own text */
  tr?: string;
  rel: Rel | 'now';
  gloss?: string;
  /** Phase 3 item 6: a second source the entry names beside this step ("and Old French part") */
  also?: string;
  /** the sources call this step possible but not certain (drawn fainter, labelled in the word card) */
  uncertain?: boolean;
  /** "ultimately from": the entry skips the steps in between (drawn as a dotted, elided line) */
  ultimately?: boolean;
  /** date used to place the hop on the timeline (negative = BCE); strictly decreasing along a chain.
   *  Usually the middle of the language's period, so it is NOT shown as a date unless `exact`. */
  year: number;
  /** true when `year` is a real date for this word from the sources (robot: Czech, 1920) */
  exact: boolean;
  /** what to show as the date: the exact year ("1920") or the language's period ("9th–14th c.") */
  date: string;
  lat: number;
  lon: number;
  recon: boolean;
  family: string;
}

/** note: the data states an origin but no journey ("Abbreviation of electronic mail."). */
export type WordStatus = 'ok' | 'unknown' | 'imitative' | 'missing' | 'note';

export interface ResolvedWord {
  index: number;
  token: Token;
  /** the word actually looked up (after lemma), e.g. mice -> mouse */
  base: string | null;
  status: WordStatus;
  /** hops[0] is always the present-day English starting point */
  hops: Hop[];
  family: FamilyKey;
  /** data-file family of the oldest non-PIE hop ('english' for words coined in English) */
  familyDetail: string;
  viaFrench: boolean;
  isFunction: boolean;
  /** the stated origin, for words without a journey (and for unknown/imitative words when the data says more) */
  note?: string;
  /** Phase 3 item 7: one part of a compound (egg of eggplant). All parts share the token (`index`). */
  part?: { of: string; k: number; n: number };
  /** on the first part of a compound: how the entry states the compound ("Old English sum þing") */
  compoundNote?: string;
  /** share of this word in the statistics (a compound's parts split one word: 1/n each); default 1 */
  weight?: number;
  /** Phase 3 items 2 and 4: the everyday meanings this spelling has (left: past of leave / the direction);
   *  `sense` is the one shown. The word card lets the visitor switch. */
  senses?: { label: string; pos: string }[];
  sense?: number;
  /** Phase 3 item 8: a personal name or an abbreviation, shown without a journey and left out of the shares */
  nameLike?: 'name' | 'abbr';
}

/** Phase 3 item 7: a compound's parts are separate words sharing one token: selecting one selects all.
 *  True when word i belongs to the selected word (`sel` -1 = nothing selected). */
export function inSelection(words: ResolvedWord[], sel: number, i: number): boolean {
  if (sel < 0) return false;
  return sel === i || (words[sel] !== undefined && words[i] !== undefined && words[sel].index === words[i].index);
}
