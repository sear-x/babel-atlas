import type { ResolvedWord } from '../data/types';

/** The stages of English itself: a chain's first step outside these is how the word came into English. */
const ENGLISH = new Set(['en', 'enm', 'ang']);
/** Shown as "Proto-Indo-European" etc. when telling how far back native words go. */
const DEEP = new Set(['ine-pro', 'gem-pro', 'gmw-pro']);

export interface EntryRow {
  /** grouping key */
  key: string;
  n: number;
  /** e.g. "inherited from Old English", "via Old French", "from Old Norse" */
  text: string;
  inherited: boolean;
}

/**
 * How each word entered English (review round 4, item 4a): "11 inherited from Old English · 1 from Old
 * Norse · 2 via Old French". A word whose chain never leaves English's own stages, or leaves them by
 * inheritance (Old English ← Proto-Germanic), was inherited; otherwise it was borrowed from the first
 * outside language: "from" when the chain ends there, "via" when it goes further back.
 * Words not in the data, and words of unknown origin, are left out.
 */
export function entryStats(words: ResolvedWord[]): EntryRow[] {
  const rows = new Map<string, EntryRow>();
  for (const w of words) {
    if (w.status !== 'ok' || w.hops.length < 2 || w.nameLike) continue;
    const hops = w.hops;
    let i = 1;
    while (i < hops.length && ENGLISH.has(hops[i].lang)) i++;
    let key: string, text: string, inherited: boolean;
    if (i >= hops.length || hops[i].rel === 'inh') {
      const last = hops[Math.min(i, hops.length) - 1];
      inherited = true;
      key = 'inh:' + last.lang;
      text = last.lang === 'en' ? 'coined in English' : `inherited from ${last.langName}`;
    } else {
      const h = hops[i];
      const via = i < hops.length - 1;
      inherited = false;
      key = (via ? 'via:' : 'from:') + h.lang;
      text = h.rel === 'cal' ? `modelled on ${h.langName}` : `${via ? 'via' : 'from'} ${h.langName}`;
    }
    const r = rows.get(key);
    // (planner's review B9: whole numbers only, like the percentages beside them: a compound's part is counted
    // as one, "1 via Anglo-Norman", where it used to be its share of the word, "½ via Anglo-Norman")
    const wt = 1;
    if (r) r.n += wt;
    else rows.set(key, { key, n: wt, text, inherited });
  }
  return [...rows.values()].sort((a, b) => b.n - a.n || Number(b.inherited) - Number(a.inherited) || a.text.localeCompare(b.text));
}

/**
 * For words inherited all the way (native words): how far back the record goes, e.g. "8 traced back to
 * Proto-Indo-European · 3 to Proto-Germanic". Only the reconstructed stages count.
 */
export function depthStats(words: ResolvedWord[]): { n: number; langName: string }[] {
  const rows = new Map<string, { n: number; langName: string; order: number }>();
  for (const w of words) {
    if (w.status !== 'ok' || w.hops.length < 2 || w.nameLike) continue;
    if (w.hops.some((h, i) => i > 0 && (h.rel === 'bor' || h.rel === 'cal'))) continue;
    const last = w.hops[w.hops.length - 1];
    if (!DEEP.has(last.lang)) continue;
    const r = rows.get(last.lang);
    const wt = 1;
    if (r) r.n += wt;
    else rows.set(last.lang, { n: wt, langName: last.langName, order: last.year });
  }
  return [...rows.values()].sort((a, b) => a.order - b.order).map(({ n, langName }) => ({ n, langName }));
}

/** A count shown in the statistics: whole words as 3, a compound's split share as 2½ or 1⅓ (Phase 3 item 7). */
export function countLabel(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const f = n - whole;
  if (f < 0.01) return String(whole);
  const frac = [[1 / 2, '½'], [1 / 3, '⅓'], [2 / 3, '⅔'], [1 / 4, '¼'], [3 / 4, '¾']].find(([v]) => Math.abs((v as number) - f) < 0.01);
  const fs = frac ? (frac[1] as string) : f.toFixed(1).slice(1);
  return frac ? (whole ? whole + fs : fs) : (n.toFixed(1));
}
