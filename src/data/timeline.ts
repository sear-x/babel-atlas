import type { ResolvedWord } from './types';
import { NOW_YEAR } from './resolve';

/**
 * Non-linear mapping between animation progress p ∈ [0,1] and calendar year.
 * Every distinct hop date ("event") gets a roughly equal slice of time, plus a little extra for long
 * empty gaps (log-scaled), so the clock lingers where hops are dense and races across empty millennia.
 */
export class TimeMap {
  /** descending years: NOW … oldest */
  readonly years: number[];
  /** cumulative progress at each year, same length, 0 … 1 */
  readonly marks: number[];
  readonly oldest: number;

  constructor(eventYears: number[]) {
    const ys = [...new Set([NOW_YEAR, ...eventYears.map((y) => Math.round(y))])].sort((a, b) => b - a);
    if (ys.length === 1) ys.push(NOW_YEAR - 500);
    // a short tail past the oldest event so it doesn't land on the very last frame
    const span = ys[0] - ys[ys.length - 1];
    ys.push(ys[ys.length - 1] - Math.max(60, span * 0.04));
    const weights: number[] = [];
    for (let i = 1; i < ys.length; i++) {
      const gap = ys[i - 1] - ys[i];
      weights.push(1 + 0.55 * Math.log10(1 + gap));
    }
    weights[0] *= 0.5; // move on quickly: the first streams should leave England within ~3 s (review round 2)
    const total = weights.reduce((a, b) => a + b, 0);
    const marks = [0];
    let acc = 0;
    for (const w of weights) marks.push((acc += w) / total);
    marks[marks.length - 1] = 1;
    this.years = ys;
    this.marks = marks;
    this.oldest = ys[ys.length - 1];
  }

  static fromWords(words: ResolvedWord[]): TimeMap {
    return new TimeMap(words.flatMap((w) => w.hops.map((h) => h.year)));
  }

  yearAt(p: number): number {
    const q = Math.min(1, Math.max(0, p));
    const { marks, years } = this;
    for (let i = 1; i < marks.length; i++) {
      if (q <= marks[i]) {
        const t = (q - marks[i - 1]) / (marks[i] - marks[i - 1] || 1);
        return years[i - 1] + (years[i] - years[i - 1]) * t;
      }
    }
    return years[years.length - 1];
  }

  progressAt(year: number): number {
    const { marks, years } = this;
    if (year >= years[0]) return 0;
    for (let i = 1; i < years.length; i++) {
      if (year >= years[i]) {
        const t = (years[i - 1] - year) / (years[i - 1] - years[i] || 1);
        return marks[i - 1] + (marks[i] - marks[i - 1]) * t;
      }
    }
    return 1;
  }

  /**
   * Run length in seconds: 12 to 20 s, longer for each distinct step (language) the sentence's words pass
   * through, so each step can be followed (8 to 14 s was too fast for the owner, 16 to 30 s too long).
   * Words with no journey (unknown, not in the data) add nothing.
   */
  static duration(distinctHops: number): number {
    return Math.min(20, Math.max(12, 9 + distinctHops * 0.8));
  }

  /** Tick marks for the timeline UI: round years spread across the progress bar. */
  ticks(maxTicks = 7): { year: number; p: number }[] {
    const candidates = [2000, 1500, 1000, 500, 1, -500, -1000, -2000, -3000, -4000, -5000, -8000];
    const out: { year: number; p: number }[] = [];
    for (const y of candidates) {
      if (y > this.years[0] || y < this.oldest) continue;
      const p = this.progressAt(y);
      if (out.length && p - out[out.length - 1].p < 0.09) continue;
      out.push({ year: y, p });
    }
    return out.slice(0, maxTicks);
  }
}

export function formatYear(year: number, circa = true): string {
  const y = Math.round(year);
  if (y >= NOW_YEAR) return String(NOW_YEAR);
  const c = circa ? 'c. ' : '';
  if (y < 1) return `${c}${Math.max(1, Math.abs(y))} BCE`; // Phase 3 visual item 7: "4500 BCE" everywhere, no thousands comma
  return `${c}${y}`;
}

/** 1 -> "1st", 2 -> "2nd", 13 -> "13th", 21 -> "21st" */
export function ordinal(n: number): string {
  const t = n % 100;
  const s = t >= 11 && t <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th';
  return `${n}${s}`;
}

/** Century of a year that STARTS a period (800 -> 9th) and of one that ENDS it (1400 -> 14th). */
const centuryFrom = (y: number) => Math.floor(y / 100) + 1;
const centuryTo = (y: number) => Math.floor((y - 1) / 100) + 1;
const roundBce = (y: number) => {
  const a = Math.abs(y);
  return a >= 1000 ? Math.round(a / 100) * 100 : a >= 100 ? Math.round(a / 50) * 50 : Math.max(1, Math.round(a));
};

/**
 * How a language's period is shown when we have no date for the word itself — never an invented
 * single year. Old French (800–1400) -> "9th–14th c."; Latin (−75–200) -> "c. 75 BCE–200 CE";
 * Proto-Indo-European (−4500–−2500) -> "c. 4500–2500 BCE"; Dutch (1500–today) -> "since 16th c.".
 */
export function periodLabel(from: number, to: number): string {
  const living = to >= NOW_YEAR - 30;
  if (living) return from >= 1 ? `since ${ordinal(centuryFrom(from))} c.` : `since c. ${roundBce(from)} BCE`;
  if (from >= 1) {
    const a = centuryFrom(from);
    const b = centuryTo(to);
    return a >= b ? `${ordinal(b)} c.` : `${ordinal(a)}–${ordinal(b)} c.`;
  }
  if (to <= 0) return `c. ${roundBce(from)}–${roundBce(to)} BCE`;
  return `c. ${roundBce(from)} BCE–${to} CE`;
}

/**
 * Big counter during the flight, at honest precision: "today", then whole centuries ("17th century"),
 * then rounded BCE dates ("c. 500 BCE", "c. 4000 BCE"). Returns [main text, small suffix].
 */
export function counterParts(year: number): [string, string] {
  const y = Math.round(year);
  if (y >= NOW_YEAR - 10) return ['today', ''];
  if (y >= 1) return [ordinal(centuryFrom(y)), 'century'];
  const a = Math.abs(y);
  const r = a >= 1000 ? Math.round(a / 500) * 500 : Math.max(100, Math.round(a / 100) * 100);
  return [`c. ${r}`, 'BCE'];
}
