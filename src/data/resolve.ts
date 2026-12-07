import type { DataLoader } from './loader';
import type { FamilyKey, Hop, Lang, LangTable, RawEntry, RawHop, RawMulti, RawSense, Rel, ResolvedWord, Token } from './types';
import { chooseSense, contextOf, posClass, type SenseContext } from './context';
import { tokenize } from './tokenize';
import { periodLabel } from './timeline';
import { familyOfLang } from '../ui/families';

/** "today" is the visitor's own year (Phase 2 item 22), read once when the page loads. */
export const NOW_YEAR = new Date().getFullYear();

const FUNCTION_WORDS = new Set(
  'a an the and or but nor of to in on at by for with from into onto upon as than that this these those is am are was were be been being do does did have has had not no so if then it its i me my we us our you your he him his she her they them their there here what which who whom whose when where why how will would shall should can could may might must just'.split(
    ' ',
  ),
);
const FRENCH = new Set(['fro', 'frm', 'fr', 'xno', 'fro-nor', 'nrf', 'fr-CA']);

/** Small deterministic hash -> [0,1) so the same word always gets the same offsets. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

function minGap(year: number): number {
  return year > 1000 ? 20 : year > 0 ? 40 : 100;
}

/**
 * Turns a shipped chain into dated, positioned hops. Every language sits at one fixed point (its
 * historical centre), so words passing through the same language meet there.
 * Dates: a hop shows a year only when the data gives one for this word; otherwise it shows the
 * language's period ("9th–14th c."). The hidden `year` used to order the animation is forced to go
 * strictly backward along the chain.
 */
export function buildHops(word: string, raw: RawHop[], langs: LangTable): Hop[] {
  const en = langs.en as Lang;
  const hops: Hop[] = [
    { lang: 'en', langName: 'Modern English', form: word, rel: 'now', year: NOW_YEAR, exact: false, date: 'today', lat: en.lat, lon: en.lon, recon: false, family: 'germanic' },
  ];
  raw.forEach(([code, form, rawRel, gloss, given, tr, also]) => {
    const uncertain = rawRel.includes('?');
    const ultimately = rawRel.includes('~');
    const rel = rawRel.replace(/[?~]/g, '') as Rel;
    const L = langs[code];
    if (!L) return; // never happens with validated data; skip defensively
    const prev = hops[hops.length - 1];
    const exact = typeof given === 'number' && given < prev.year;
    let year: number;
    if (exact) year = given as number;
    else if (rel === 'root') year = prev.year - 1;
    else {
      year = Math.min(L.year, prev.year - minGap(prev.year));
      if (year !== L.year) year = Math.round(year / 10) * 10;
      if (year >= prev.year) year = prev.year - 1;
    }
    hops.push({
      lang: code,
      langName: rel === 'root' ? 'English' : L.name,
      form,
      ...(tr ? { tr } : {}),
      rel,
      ...(gloss ? { gloss } : {}),
      ...(also ? { also } : {}),
      ...(uncertain ? { uncertain: true } : {}),
      ...(ultimately ? { ultimately: true } : {}),
      year,
      exact,
      date: exact ? String(given) : rel === 'root' ? '' : periodLabel(L.from, L.to),
      lat: L.lat,
      lon: L.lon,
      recon: L.recon || form.startsWith('*'),
      family: L.family,
    });
  });
  return hops;
}

/**
 * The one family rule (P2.3 item 2), used by the word card, legend, statistics and poster:
 * colour = family of the oldest real ancestor reached by inheritance, borrowing or derivation.
 * "Ultimately" steps are real ancestry with the steps in between skipped, so they count (sofa: French, then
 * ultimately Arabic, is Semitic). "Modelled on" (calque) steps do not count, nor anything after them;
 * neither does Proto-Indo-European alone (it is the ancestor of most families, so the step before it decides).
 * Uncertain ("probably", "perhaps") steps still count: Wiktionary marks many main routes that way (realize from
 * French, wine from Latin), and dropping them turned such words grey or Germanic. Phase 2 review fix 1.
 */
export function originFamily(hops: Hop[]): { family: FamilyKey; detail: string; viaFrench: boolean } {
  const real: Hop[] = [];
  for (const h of hops) {
    if (h.rel === 'now' || h.rel === 'root') continue;
    if (h.rel === 'cal') break; // nothing after a calque counts
    real.push(h);
  }
  if (!real.length) {
    const coined = hops.some((h) => h.rel === 'root' || h.rel === 'cal');
    return { family: coined ? 'germanic' : 'unknown', detail: coined ? 'english' : 'unknown', viaFrench: false };
  }
  let oldest = real[real.length - 1];
  // (round 2, R3: the colour follows the oldest CERTAIN step: person's hedged Etruscan step does not set it
  // when a certain Latin ancestor exists)
  // (Phase 3 build 3: an English stage is never that certain step when an older, hedged one exists: complete,
  // Middle English compleet < Old French complet? < Latin is Latin & Romance, not Germanic)
  const ENG = new Set(['en', 'enm', 'ang']);
  const counts = (h: Hop) => !h.uncertain && h.family !== 'pie' && !(ENG.has(h.lang) && real.some((g) => g !== h && !ENG.has(g.lang) && g.family !== 'pie'));
  const certain = real.some(counts);
  for (let i = real.length - 1; i >= 0; i--) {
    if (real[i].family !== 'pie' && (!certain || counts(real[i]))) { oldest = real[i]; break; }
  }
  const src = oldest.family === 'pie' ? real[0] : oldest;
  const detail = src.family;
  const family = familyOfLang(src.lang, src.family);
  const viaFrench = family === 'italic' && real.some((h) => FRENCH.has(h.lang));
  return { family, detail, viaFrench };
}

export const isMulti = (e: RawEntry | undefined): e is RawMulti => !!e && typeof e === 'object' && !Array.isArray(e) && Array.isArray((e as RawMulti).s);

/** word -> lemma -> chain. Own chain wins; otherwise follow up to two lemma steps (children's -> children -> child).
 *  A lemma may name the part of speech the form belongs to ("drink#verb"): returned as `pos`. */
export async function lookupWord(
  norm: string,
  loader: DataLoader,
): Promise<{ base: string | null; entry: RawEntry | undefined; pos?: string }> {
  const lemmas = await loader.lemmas();
  const tryChain = async (start: string) => {
    let w = start;
    let pos: string | undefined;
    for (let step = 0; step < 3; step++) {
      const e = await loader.entry(w);
      if (e !== undefined) return { base: w, entry: e, ...(pos ? { pos } : {}) };
      const next = lemmas[w];
      if (!next) break;
      const [b, p] = next.split('#');
      if (b === w) break;
      if (p && !pos) pos = p;
      w = b;
    }
    return null;
  };
  const direct = await tryChain(norm);
  if (direct) return direct;
  // fallbacks for words outside the build-time lists: accents (café -> cafe), then plain English endings
  const plain = norm.normalize('NFD').replace(/\p{M}+/gu, '');
  const cands = new Set<string>();
  if (plain !== norm) cands.add(plain);
  for (const w of [norm, plain]) {
    if (w.length < 5) continue;
    if (w.endsWith('ies')) cands.add(w.slice(0, -3) + 'y');
    if (w.endsWith('es')) cands.add(w.slice(0, -2));
    if (w.endsWith('s') && !w.endsWith('ss')) cands.add(w.slice(0, -1));
    if (w.endsWith('ed')) cands.add(w.slice(0, -2)).add(w.slice(0, -1));
    if (w.endsWith('ing')) cands.add(w.slice(0, -3)).add(w.slice(0, -3) + 'e');
    // adverbs: adequately -> adequate, happily -> happy, historically -> historical -> historic
    if (w.endsWith('ily')) cands.add(w.slice(0, -3) + 'y');
    if (w.endsWith('ally')) cands.add(w.slice(0, -4) + 'al').add(w.slice(0, -4));
    if (w.endsWith('ly')) cands.add(w.slice(0, -2));
    // adjectives in -al / -ical: historical -> historic -> history
    if (w.endsWith('ical')) cands.add(w.slice(0, -2)).add(w.slice(0, -4) + 'y');
  }
  for (const c of cands) {
    const r = await tryChain(c);
    if (r && (Array.isArray(r.entry) || isMulti(r.entry))) return r;
  }
  return { base: null, entry: undefined };
}

/**
 * A word's history for one meaning. A multi-meaning entry gives its senses (labels) and the chosen one; a
 * meaning that is another word's history (left: past tense of leave) is followed to that word, taking its
 * meaning of the same part of speech.
 */
async function senseEntry(
  found: { base: string | null; entry: RawEntry | undefined; pos?: string },
  loader: DataLoader,
  ctx: SenseContext | null,
  force: number | undefined,
): Promise<{ base: string | null; entry: RawEntry | undefined; senses?: { label: string; pos: string }[]; sense?: number }> {
  let { base, entry } = found;
  if (!isMulti(entry)) return { base, entry };
  const list = entry.s;
  const k = force !== undefined && force >= 0 && force < list.length ? force : chooseSense(list, ctx, found.pos);
  const senses = list.map((s) => ({ label: s.l, pos: s.p }));
  let s: RawSense = list[k];
  for (let depth = 0; s.v && depth < 3; depth++) {
    const sub = await lookupWord(s.v, loader);
    base = sub.base;
    entry = sub.entry;
    if (!isMulti(entry)) return { base, entry, senses, sense: k };
    const want = posClass(s.p);
    s = entry.s[Math.max(0, entry.s.findIndex((x) => posClass(x.p) === want))];
  }
  return { base, entry: s.e, senses, sense: k };
}

export interface ResolveOptions {
  /** the meaning to show for a token (from the word card's switch), by token index */
  senses?: Map<number, number>;
}

/** hint.pos: the part of speech the token must be (the verb before a joined n't); hint.quiet: show no
 *  other meanings (a contraction's parts: 'll is will the verb, never will the testament) */
export async function resolveToken(token: Token, index: number, loader: DataLoader, ctx: SenseContext | null = null, force?: number, hint: { pos?: string; quiet?: boolean } = {}): Promise<ResolvedWord> {
  const langs = await loader.langs();
  const display = token.norm ?? token.text.toLowerCase();
  const base: ResolvedWord = {
    index,
    token,
    base: null,
    status: 'missing',
    hops: buildHops(display, [], langs),
    family: 'unknown',
    familyDetail: 'unknown',
    viaFrench: false,
    isFunction: FUNCTION_WORDS.has(display),
  };
  if (!token.norm) return base;
  const found = await lookupWord(token.norm, loader);
  // a form routed to one part of speech of its base (drank -> drink, the verb) has made its choice already
  const routed = !!found.pos;
  if (hint.pos && !found.pos) found.pos = hint.pos;
  const { base: foundBase, entry, senses, sense } = await senseEntry(found, loader, ctx, routed || hint.quiet ? undefined : force);
  if (senses && senses.length > 1 && !routed && !hint.quiet) {
    base.senses = senses;
    base.sense = sense;
  }
  return fillWord(base, foundBase, entry, display, langs);
}

function fillWord(base: ResolvedWord, found: string | null, entry: RawEntry | undefined, display: string, langs: LangTable): ResolvedWord {
  if (entry === undefined || isMulti(entry) || isCompound(entry)) return base;
  base.base = found;
  if (typeof entry === 'string') {
    base.status = entry === 'imitative' ? 'imitative' : 'unknown';
    return base;
  }
  if (!Array.isArray(entry)) {
    base.note = entry.note;
    if (entry.kind === 'name' || entry.kind === 'abbr') {
      base.status = 'note';
      base.nameLike = entry.kind;
      // an everyday abbreviation (TV, UK) is formed in English: coloured as an English coinage, like clippings
      if (entry.kind === 'abbr') { base.family = 'germanic'; base.familyDetail = 'english'; }
      return base;
    }
    base.status = entry.kind === 'note' ? 'note' : entry.kind;
    // an origin stated as formed in English (abbreviation, clipping, blend, compound) is an English coinage
    // (round 2, R3: also where the note names the English word it is shortened from anywhere in it: mum, "an
    // abbreviation of mummy")
    if (entry.kind === 'note' && (/^(Formed in English|Abbreviation|Clipping|Contraction|Blend|Shortened|Back-formation|Coined)/i.test(entry.note) || /\b(?:an? )?(?:abbreviation|clipping|shortening|shortened form) of [a-z]+\b/.test(entry.note))) {
      base.family = 'germanic';
      base.familyDetail = 'english';
    }
    return base;
  }
  base.hops = buildHops(display, entry, langs);
  const fam = originFamily(base.hops);
  base.status = 'ok';
  base.family = fam.family;
  base.familyDetail = fam.detail;
  base.viaFrench = fam.viaFrench;
  return base;
}

const HYPHEN_PREFIX = new Set('pre re un non anti co sub super semi mid mis over under out post multi inter counter de dis micro mini mega'.split(' '));

const VERB_PREFIX = new Set(['pre', 're', 'mis', 'de']);

export const isCompound =(e: RawEntry | undefined): e is { c: string[]; n?: string } => !!e && typeof e === 'object' && !Array.isArray(e) && Array.isArray((e as { c?: unknown }).c);

/**
 * Phase 3 item 7: a compound (eggplant = egg + plant) becomes one resolved word per part, all on the same
 * token; each part carries its own journey and half (a third…) of the word's weight in the statistics.
 */
async function expandCompound(w: ResolvedWord, parts0: string[], note0: string | undefined, loader: DataLoader): Promise<ResolvedWord[]> {
  const langs = await loader.langs();
  const out: ResolvedWord[] = [];
  // Round 2 R2: a part that is itself a compound is drawn through its own parts, one level deep and at most
  // four parts in all (everyone = every + one, every = ever + each: ever, each, one); deeper parts are named only
  let parts = parts0;
  let note = note0;
  const inner: string[] = [];
  const flat: string[] = [];
  for (const p of parts0) {
    const e = (await lookupWord(p, loader)).entry;
    if (isCompound(e) && e.c.length >= 2 && parts0.length - 1 + e.c.length <= 4) { flat.push(...e.c); inner.push(`${p} = ${e.c.join(' + ')}`); }
    else flat.push(p);
  }
  if (inner.length) { parts = flat; note = `${note ?? ''}${note ? ' ' : ''}In turn ${inner.join('; ')}.`; }
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    const found = await lookupWord(p, loader);
    // the last part of a compound is its head, a noun where the part has a noun meaning (home-work, net-work,
    // break-fast: the noun "work", not the verb)
    // after a verb-forming prefix (pre-heat, re-write, mis-read, de-frost) the head is the verb
    const headPos = VERB_PREFIX.has(parts[0]) ? 'verb' : 'noun';
    const { base: b, entry } = await senseEntry(k === parts.length - 1 && !found.pos ? { ...found, pos: headPos } : found, loader, null, undefined);
    let r: ResolvedWord = {
      ...w,
      hops: buildHops(p, [], langs),
      status: 'missing',
      family: 'unknown',
      familyDetail: 'unknown',
      viaFrench: false,
      senses: undefined,
      sense: undefined,
      note: undefined,
    };
    // a part that is itself a compound (some + thing inside something-else) shows its own stated origin only
    r = fillWord(r, b, isCompound(entry) ? { note: `Formed from ${entry.c.join(' + ')}.`, kind: 'note' } : entry, p, langs);
    r.base = b ?? p;
    r.part = { of: w.token.norm ?? w.token.text, k, n: parts.length };
    r.weight = 1 / parts.length;
    if (k === 0 && note) r.compoundNote = note;
    out.push(r);
  }
  return out;
}

/** Tokenize + resolve a whole sentence. Tokens without a lookup (numbers) are dropped from the result. */
export async function resolveSentence(input: string, loader: DataLoader, opts: ResolveOptions = {}): Promise<{ tokens: Token[]; words: ResolvedWord[] }> {
  const tokens = tokenize(input);
  return resolveTokens(tokens, loader, opts);
}

export async function resolveTokens(tokens: Token[], loader: DataLoader, opts: ResolveOptions = {}): Promise<{ tokens: Token[]; words: ResolvedWord[] }> {
  const norms = tokens.map((t) => t.norm).filter((n): n is string => !!n);
  const lemmas = await loader.lemmas();
  await loader.prefetch([...norms, ...norms.map((n) => (lemmas[n] || '').split('#')[0]).filter(Boolean)]);
  // Phase 3 item 5: a contraction typed without its apostrophe that is also a word (cant): the visitor
  // chose the word (sense 1 in the card), so it is looked up whole and its second part shows no journey
  const whole = new Set<number>();
  tokens.forEach((t, i) => {
    if (t.alt && opts.senses?.get(i) === 1 && tokens[i + 1]?.join) whole.add(i);
  });
  if (whole.size) await loader.prefetch([...whole].map((i) => tokens[i].alt!));
  // Phase 3 item 10: a prefix typed with a hyphen (pre-heat, over-mix, re-use) is the word written whole
  // (preheat, overmix), when the data has that word; the token shows the word, its second part no journey
  const joinedWord = new Map<number, string>();
  for (let i = 0; i + 1 < tokens.length; i++) {
    const t = tokens[i], n = tokens[i + 1];
    if (!t.norm || !n.norm || !n.join || !n.pre.startsWith('-') || !HYPHEN_PREFIX.has(t.norm)) continue;
    const found = await lookupWord(t.norm + n.norm, loader);
    if (found.entry !== undefined) joinedWord.set(i, t.norm + n.norm);
  }
  const isContrPart = (t: Token | undefined) => !!t && t.join && (/^'|^n't$/i.test(t.text) || (t.norm === 'not' && /^nt$/i.test(t.text)) || /^(m|ve|ll|re|s|d)$/i.test(t.text));
  const words = await Promise.all(
    tokens.map(async (t, i) => {
      if (!t.norm) return [];
      if (i > 0 && (whole.has(i - 1) || joinedWord.has(i - 1))) return [];
      if (joinedWord.has(i)) return [await resolveToken({ ...t, norm: joinedWord.get(i)! }, i, loader, contextOf(tokens, i), opts.senses?.get(i))];
      if (t.alt) {
        const contr = `${t.text}${tokens[i + 1]?.text ?? ''}`;
        const senses = [
          { label: `${contr.toLowerCase()} = ${t.norm} + ${tokens[i + 1]?.norm ?? ''}`, pos: 'contraction' },
          { label: `the word “${t.alt}”`, pos: 'word' },
        ];
        const w = whole.has(i)
          ? await resolveToken({ ...t, norm: t.alt }, i, loader, null, undefined, { quiet: true })
          : await resolveToken(t, i, loader, contextOf(tokens, i), undefined, { quiet: true });
        w.senses = senses;
        w.sense = whole.has(i) ? 1 : 0;
        return [w];
      }
      const beforeNot = tokens[i + 1]?.join && tokens[i + 1]?.norm === 'not';
      const hint = isContrPart(t) ? { quiet: true } : beforeNot ? { pos: 'verb', quiet: true } : {};
      const w = await resolveToken(t, i, loader, contextOf(tokens, i), opts.senses?.get(i), hint);
      // compounds: looked up again to read the parts (resolveToken keeps them as a plain word)
      const found = await lookupWord(t.norm, loader);
      const { entry } = await senseEntry(found, loader, contextOf(tokens, i), w.sense);
      if (isCompound(entry)) {
        await loader.prefetch(entry.c);
        const parts = await expandCompound(w, entry.c, entry.n, loader);
        if (parts.some((p) => p.status !== 'missing')) return parts;
      }
      return [w];
    }),
  );
  return { tokens, words: words.flat() };
}
