import type { RawSense, Token } from './types';
import COLLOC from './collocations.json';

/**
 * Phase 3 (P3.2 item 4): picks one of a word's everyday meanings from its neighbours, only where that is
 * reliable; otherwise the common meaning (the first). The word card always offers the others.
 *  - after a/the/my… (a determiner or possessive), when the word ends the phrase (punctuation or a
 *    preposition, conjunction or verb follows: "the fat from", not "a flat tyre", "the second exit") and the
 *    everyday meaning is not a verb, or the phrase does not follow a preposition ("rejected the offer";
 *    not "to the boil", where the verb's own history has the noun too) -> the noun
 *  - after I/you/he/she/we/they, to, a modal, not, do/does/did -> the verb ("she rose", "I can", "to fire");
 *    never for polite "please" ("could you please pass")
 *  - after a form of be or have                                -> the past participle meaning ("were left", "has found")
 *  - turn/turned/keep… left, left hand/side/wing               -> the direction
 *  - a capitalised word inside a sentence                      -> the capitalised meaning (the month May)
 *  - a command at the start of a sentence, followed by a/the/it/with… -> the verb ("Grate the carrots",
 *    "Season with salt", "Toast the nuts")
 *  - right before a place or time word (right outside, right now) or after "know" at the end -> the adverb
 *  - ya/yeah opening a sentence before I/you/we…                -> yes
 *  - fixed pairs: post office -> the mail
 * Every rule is tested on sentences from the development set (tests/context.test.ts).
 */
const POSS = new Set('my your his its our their whose'.split(' '));
const DEGREE = new Set('bit little lot very most more least few couple'.split(' '));
const DET = new Set('a an the my your his her its our their this that these those some any no every each another either neither'.split(' '));
const SUBJ = new Set('i you he she we they'.split(' '));
const VERB_LEAD = new Set('to can could will would shall should may might must not do does did don’t never also just'.split(' '));
const BE_HAVE = new Set('am is are was were be been being has have had having get got gets'.split(' '));
const DIR_LEAD = new Set('turn turned turns turning keep kept go went bear veer'.split(' '));
// words after which a noun phrase has ended
const PHRASE_END = new Set('of from in on at to for with by and or but is was are were has have had will would can could should into onto over under than as above below behind near beside across along through'.split(' '));
const NOT_VERB_AFTER_SUBJ = new Set(['please']);
const DIR_NEXT = new Set('hand side wing arm leg foot eye ear corner lane turn bank'.split(' '));
// after a command word at the start of a sentence ("Grate the", "Season with", "Chill it")
const COMMAND_NEXT = new Set([...DET, 'it', 'them', 'me', 'him', 'her', 'us', 'with', 'up', 'down', 'out', 'off', 'over', 'gently', 'lightly', 'well', 'for', 'until']);
// right + a place or time word: the adverb "exactly, directly"
const ADV_NEXT = new Set('outside inside behind before after now here there away back next in on at into onto through over under up down across beside by opposite along round around off'.split(' '));
const YES_LEAD = new Set(['ya', 'yeah', 'yep', 'yup']);
const PREP = new Set('to into onto at in on from for with by of'.split(' '));
const PAIR: Record<string, Record<string, RegExp>> = { post: { office: /mail/i }, close: { to: /near/i } };
// Phase 3 review A3: words after which an adjective describes the subject ("it is close", "she seems kind",
// "very light"); a form of be is followed by a participle instead when the word has one (were left)
const LINK = new Set('am is are was were be been being seem seems seemed become becomes became feel feels felt look looks looked sound sounds sounded remain remains remained stay stays stayed get gets got getting'.split(' '));
const INTENS = new Set('very so too quite really pretty extremely rather fairly most more less incredibly'.split(' '));
// common adjectives before a noun (a red rose, the wild rose): the word after them is the noun
const ADJ_COMMON = new Set('red white pink yellow blue black green wild single beautiful lovely small big little large fresh dried dead new old young good bad long short tall high low hot cold warm sweet sour wet dry dark bright pale deep tiny huge single only same other first last next whole real true wrong right best worst little great nice fine'.split(' '));
// after a noun subject, these say the word is its verb (prices rose by, the sun rose above, the talks ended)
const VERB_NEXT = new Set('above up down over by to from again sharply steadily slightly quickly slowly early late rapidly out off back after before into through that this yesterday today last'.split(' '));
// Round 2 R4: words that open a clause, and prepositions that follow a subject noun (talks between, rules in)
const CLAUSE = new Set('as while when whereas because although though since until unless once after before if'.split(' '));
const SUBJ_PREP = new Set('between in on of against for with over at among about'.split(' '));
const FUNCTION = new Set([...DET, ...SUBJ, ...VERB_LEAD, ...BE_HAVE, ...PREP, 'and', 'or', 'but', 'so', 'if', 'when', 'as', 'than', 'that', 'which', 'who', 'what', 'where', 'it', 'there', 'here', 'me', 'him', 'us', 'them', 'very', 'too', 'not']);

export const posClass = (p: string): string => (p === 'modal' || p === 'aux' ? 'verb' : p === 'article' ? 'det' : p);

/** Round 2 R4: the fixed phrases of src/data/collocations.json, parsed once: word -> rules (slots before and
 *  after the word, each a list of alternatives, each alternative one or more words). */
type Slot = string[][];
const NUMBER = /^[0-9][0-9.,]*$/;
interface Colloc { before: Slot[]; after: Slot[]; pick: RegExp; phrase: string }
const COLLOCS = new Map<string, Colloc[]>();
for (const r of (COLLOC as { rules: { phrase: string; word: string; pick: string }[] }).rules) {
  const slots = r.phrase.split(' ');
  const at = slots.findIndex((s) => s.startsWith('['));
  const parse = (s: string): Slot => s.split('|').map((alt) => alt.split('_'));
  const c: Colloc = { before: slots.slice(0, at).map(parse), after: slots.slice(at + 1).map(parse), pick: new RegExp(r.pick, 'i'), phrase: r.phrase };
  const list = COLLOCS.get(r.word) ?? [];
  list.push(c);
  COLLOCS.set(r.word, list);
}
/** The first fixed phrase around token i, if any: the meaning label it picks. Words only (a full stop or comma
 *  between two words breaks the phrase). */
export function collocationAt(tokens: Token[], i: number): Colloc | null {
  const list = COLLOCS.get(tokens[i].norm ?? '');
  if (!list) return null;
  // (Milestone 1: a number written in digits is a slot too, matched by the alternative "#": 10 bucks)
  const isNum = (k: number) => !tokens[k].norm && NUMBER.test(tokens[k].text);
  const idx = tokens.map((_, k) => k).filter((k) => tokens[k].norm || isNum(k));
  const pos = idx.indexOf(i);
  const norm = (k: number) => (idx[k] === undefined ? null : isNum(idx[k]) ? '#' : tokens[idx[k]].norm);
  const cut = (k: number) => /[.,;:!?)]$/.test(tokens[idx[k]]?.post ?? '');
  // match the slots after the word, left to right; then the slots before it, right to left
  const fwd = (slots: Slot[], k: number): boolean => {
    if (!slots.length) return true;
    for (const alt of slots[0]) {
      if (alt.some((w, j) => norm(k + j) !== w || cut(k + j - 1))) continue;
      if (fwd(slots.slice(1), k + alt.length)) return true;
    }
    return false;
  };
  const back = (slots: Slot[], k: number): boolean => {
    if (!slots.length) return true;
    const s = slots[slots.length - 1];
    for (const alt of s) {
      const start = k - alt.length + 1;
      if (start < 0 || alt.some((w, j) => norm(start + j) !== w || cut(start + j))) continue;
      if (back(slots.slice(0, -1), start - 1)) return true;
    }
    return false;
  };
  for (const c of list) if (fwd(c.after, pos + 1) && back(c.before, pos - 1)) return c;
  return null;
}

export interface SenseContext {
  prefer: 'noun' | 'verb' | null;
  /** the noun rule only moves off an everyday meaning that is not a verb */
  participle: boolean;
  direction: boolean;
  cap: boolean;
  /** the adverb or interjection meaning (right outside, i know right, ya i know) */
  adverb?: boolean;
  /** the noun rule may move off a verb-first word (not after a preposition) */
  nounOverVerb?: boolean;
  /** after a/the inside a phrase: a word that is first a verb takes its noun (the leaves blew, a new study links) */
  notTensed?: boolean;
  /** a/the + one word + this word at the end of a phrase: an adjective-first word takes its noun (a small flat; not keep your voice down) */
  nounOverAdj?: boolean;
  /** a fixed pair picks the meaning whose label matches (post office -> the mail) */
  label?: RegExp;
  /** the label comes from a fixed phrase (src/data/collocations.json): it outranks an inflection's part of speech */
  phrase?: boolean;
  /** Phase 3 review A3: the adjective meaning (her mean boss, it is close, she seems kind) */
  adj?: boolean;
  /** Phase 3 review A3: the verb right after a noun subject (the sun rose above, prices rose by 5%) */
  verbAfterSubject?: boolean;
}

/** What the neighbours of token i say about its part of speech. */
export function contextOf(tokens: Token[], i: number): SenseContext {
  const prevTokens = tokens.slice(0, i).filter((t) => t.norm);
  const prev = prevTokens[prevTokens.length - 1];
  // a contraction part ("n't" after did) counts as the word it stands for
  const p = prev ? prev.norm : null;
  const nextT = tokens.slice(i + 1).find((t) => t.norm);
  const next = nextT?.norm ?? null;
  // a clause break (comma, full stop) between the two words cuts the link
  const broken = !!prev && /[.,;:!?)]$/.test(prev.post);
  const t = tokens[i];
  const first = !prev || /[.!?]["”’)]*$/.test(prev.post);
  const cap = !first && /^\p{Lu}\p{Ll}/u.test(t.text);
  const ctx: SenseContext = { prefer: null, participle: false, direction: false, cap };
  if (t.norm === 'left' && ((p && !broken && DIR_LEAD.has(p)) || (next && DIR_NEXT.has(next)) || (p === 'the' && (!next || /[.,;:!?]$/.test(t.post))))) ctx.direction = true;
  const norm = t.norm ?? '';
  if (next && PAIR[norm]?.[next]) ctx.label = PAIR[norm][next];
  // Round 2 R4: a fixed phrase settles the meaning (kind of, river bank, a great deal)
  const col = collocationAt(tokens, i);
  // (Phase 3 build 3: right after "so/very/…" or "kind of/sort of" the word describes something, so the
  // adjective, and a phrase that follows it does not decide: "so mean to the main character", "kind of mean")
  const pp0 = prevTokens[prevTokens.length - 2]?.norm;
  const adjLead = !!p && !/[.,;:!?)]$/.test(prev?.post ?? '') && (INTENS.has(p) || (p === 'of' && (pp0 === 'kind' || pp0 === 'sort')));
  if (col && !adjLead) { ctx.label = col.pick; ctx.phrase = true; }
  if (adjLead) ctx.adj = true;
  if (norm === 'right' && !(p && DIR_LEAD.has(p)) && ((next && ADV_NEXT.has(next) && !/[.,;:!?]$/.test(t.post)) || (p === 'know' && (!next || /[.!?]$/.test(t.post))))) ctx.adverb = true;
  if (first && YES_LEAD.has(norm) && next && SUBJ.has(next)) ctx.adverb = true;
  if (first && next && !/[.,;:!?]$/.test(t.post) && COMMAND_NEXT.has(next)) ctx.prefer = 'verb';
  if (!p || broken) return ctx;
  const ends = !next || /[.,;:!?)]$/.test(t.post) || PHRASE_END.has(next);
  // after a/the at the end of a phrase: the noun; it moves off a verb-first word too ("rejected the offer"),
  // except after a preposition, where a verb's own history often covers the noun ("to the boil")
  const pp = prevTokens[prevTokens.length - 2]?.norm;
  const ppBroken = prevTokens.length >= 2 && /[.,;:!?)]$/.test(prevTokens[prevTokens.length - 2].post);
  // Phase 3 review A3: an adjective inside a noun phrase (a/her + mean + boss), or after be/seem/very
  if ((DET.has(p) || POSS.has(p)) && !ends && next && !FUNCTION.has(next)) ctx.adj = true;
  if (LINK.has(p) || INTENS.has(p)) ctx.adj = true;
  // the verb right after a noun subject: the + sun + rose + above; prices + rose + by
  const nounLike = !FUNCTION.has(p) && !ADJ_COMMON.has(p) && !POSS.has(p) && !/ly$/.test(p);
  const verbNext = !!next && (VERB_NEXT.has(next) || /^\d/.test(nextT?.text ?? ''));
  if (nounLike && verbNext && ((pp && DET.has(pp) && !ppBroken) || (/s$/.test(p) && !(pp && DET.has(pp))))) ctx.verbAfterSubject = true;
  // Round 2 R4: a singular noun opening a sentence or headline, then this -s word and a preposition: the verb
  // ("Court rules in favour", "Council votes against"); one noun subject agrees with a verb in -s
  const opener = prevTokens.length === 1 || (pp !== undefined && ppBroken && /[.!?]$/.test(prevTokens[prevTokens.length - 2].post));
  if (nounLike && opener && !/s$/.test(p) && /[^s]s$/.test(norm) && next && (VERB_NEXT.has(next) || SUBJ_PREP.has(next)) && !/[.,;:!?]$/.test(t.post)) ctx.verbAfterSubject = true;
  // Round 2 R4: right after a clause word (as, while, when…) an -s word followed by a preposition is the subject
  // ("as talks between producers collapse"), so its noun meaning
  if (CLAUSE.has(p) && /[^s]s$/.test(norm) && next && SUBJ_PREP.has(next)) { ctx.prefer = 'noun'; ctx.nounOverVerb = true; return ctx; }
  // a/the + common adjective + this word at the end of a phrase: the noun (a red rose)
  if (pp && DET.has(pp) && ADJ_COMMON.has(p) && ends) { ctx.prefer = 'noun'; ctx.nounOverVerb = true; }
  // a finite verb never follows a determiner (the leaves, whose turn): a possessive takes the noun even inside
  // a phrase unless the word is an -ing form (my going); after a/the a verb-first word takes its noun meaning;
  // a/the + one word at the end of a phrase is a noun too (a small flat), unless that word is a degree (a bit flat)
  if (POSS.has(p) && !/ing$/.test(norm)) { ctx.prefer = 'noun'; ctx.nounOverVerb = true; }
  else if (DET.has(p) && !ends) ctx.notTensed = true;
  else if (DET.has(p)) { if (ends) { ctx.prefer = 'noun'; ctx.nounOverVerb = !(pp && PREP.has(pp)); } }
  else if ((SUBJ.has(p) || VERB_LEAD.has(p) || p === 'not') && !NOT_VERB_AFTER_SUBJ.has(t.norm ?? '')) ctx.prefer = 'verb';
  else if (BE_HAVE.has(p)) ctx.participle = true;
  else if (pp && DET.has(pp) && ends && !DEGREE.has(p)) ctx.nounOverAdj = true;
  return ctx;
}

/** Index of the meaning to show, or 0 (the everyday one). */
export function chooseSense(senses: RawSense[], ctx: SenseContext | null, routedPos?: string): number {
  const find = (f: (s: RawSense) => boolean) => senses.findIndex(f);
  // a meaning of this part of speech: its own, else one whose etymology also covers it (fine "a penalty" is the
  // verb to fine too); a noun's meaning first (to fine is from the noun, as to bank), not an adjective's (to fine
  // "make thin" is the rarer verb)
  const ofPos = (pos: string): number => {
    const k = find((s) => posClass(s.p) === pos);
    if (k >= 0) return k;
    const also = (s: RawSense) => (s.o ?? '').split(' ').includes(pos);
    const n = find((s) => also(s) && posClass(s.p) === 'noun');
    return n >= 0 ? n : find(also);
  };
  if (ctx?.phrase && ctx.label) {
    const k = find((s) => ctx.label!.test(s.l));
    if (k >= 0) return k;
  }
  if (routedPos) {
    const k = ofPos(routedPos);
    if (k >= 0) return k;
  }
  if (!ctx) return 0;
  if (ctx.label) {
    const k = find((s) => ctx.label!.test(s.l));
    if (k >= 0) return k;
  }
  if (ctx.adverb) {
    const k = find((s) => s.p === 'adv' || s.p === 'intj' || /\byes\b|exactly/i.test(s.l));
    if (k >= 0) return k;
  }
  if (ctx.cap) {
    const k = find((s) => !!s.c);
    if (k >= 0) return k;
  }
  if (ctx.direction) {
    const k = find((s) => s.p === 'adj' || s.p === 'noun');
    if (k >= 0) return k;
  }
  if (ctx.participle) {
    const k = find((s) => !!s.v && posClass(s.p) === 'verb');
    if (k >= 0) return k;
  }
  if (ctx.verbAfterSubject) {
    const k = find((s) => posClass(s.p) === 'verb');
    if (k >= 0) return k;
  }
  if (ctx.adj) {
    const k = find((s) => posClass(s.p) === 'adj');
    if (k >= 0) return k;
  }
  if (ctx.nounOverAdj && posClass(senses[0].p) === 'adj') {
    const k = find((s) => posClass(s.p) === 'noun');
    if (k >= 0) return k;
  }
  if (ctx.notTensed && posClass(senses[0].p) === 'verb') {
    const k = find((s) => posClass(s.p) === 'noun');
    if (k >= 0) return k;
  }
  if (ctx.prefer === 'noun' && (posClass(senses[0].p) !== 'verb' || ctx.nounOverVerb)) {
    for (const want of ['noun', 'adj']) {
      const k = find((s) => posClass(s.p) === want && !s.c);
      if (k >= 0) return k;
    }
  }
  if (ctx.prefer === 'verb') {
    const k = ofPos('verb');
    if (k >= 0) return k;
  }
  return 0;
}
