// Review round 3: dates that never contradict the notes, honest counter precision, families and
// colours from one table, percentages that add up to 100, and "&" kept with its spaces.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { buildHops, resolveSentence } from '../src/data/resolve';
import { DataLoader } from '../src/data/loader';
import { tokenize, joinTokens } from '../src/data/tokenize';
import { TimeMap, counterParts, periodLabel } from '../src/data/timeline';
import { KNOWN_FAMILIES, familyColor, familyLabel, familyOfLang, originStats, roundShares, wordFamily } from '../src/ui/families';
import type { LangTable, RawHop, ResolvedWord } from '../src/data/types';

const langs: LangTable = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));
const fsFetcher = async (path: string) => JSON.parse(readFileSync('public/' + path, 'utf8'));
const loader = () => new DataLoader(fsFetcher);
const allWords: [string, RawHop[]][] = readdirSync('public/data/words')
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => Object.entries(JSON.parse(readFileSync('public/data/words/' + f, 'utf8'))) as [string, unknown][])
  .filter((e): e is [string, RawHop[]] => Array.isArray(e[1]));

describe('dates never contradict the notes (C)', () => {
  it('has the whole shipped word list to check', () => expect(allWords.length).toBeGreaterThan(5000));

  it('every year written in a note matches the date shown on that step', () => {
    const conflicts: string[] = [];
    let checked = 0;
    for (const [word, raw] of allWords) {
      const hops = buildHops(word, raw, langs);
      for (const h of hops) {
        if (!h.gloss || !h.date) continue;
        // years in the note: "coined 1920", "recorded 1608", "c. 820" (3–4 digits, not part of a longer number)
        const years = [...h.gloss.matchAll(/(?<![\d,.])(\d{3,4})(?![\d,])(?!\s*BCE)/g)].map((m) => Number(m[1])).filter((y) => y >= 500 && y <= 2026);
        if (!years.length) continue;
        checked++;
        const L = langs[h.lang];
        const ok = h.exact ? years.includes(Number(h.date)) : years.some((y) => y >= L.from - 50 && y <= L.to + 50);
        if (!ok) conflicts.push(`${word}: ${h.langName} shows "${h.date}" but the note says "${h.gloss}"`);
      }
    }
    expect(checked).toBeGreaterThan(5);
    expect(conflicts).toEqual([]);
  });

  it('only steps with a year in the data show a single year; all others show a period', () => {
    for (const [word, raw] of allWords) {
      for (const h of buildHops(word, raw, langs).slice(1)) {
        if (h.exact) expect(h.date).toMatch(/^\d{3,4}$/);
        else expect(h.date, `${word} ${h.lang}`).not.toMatch(/^c?\.?\s*\d{3,4}$/);
      }
    }
  });

  it('robot shows 1920 (the play R.U.R.), not the Czech period', async () => {
    const { words } = await resolveSentence('robot', loader());
    const czech = words[0].hops.find((h) => h.lang === 'cs');
    expect(czech?.date).toBe('1920');
    expect(czech?.gloss).toMatch(/1920/);
  });

  it('periods read as centuries or rounded BCE ranges', () => {
    expect(periodLabel(800, 1400)).toBe('9th–14th c.');
    expect(periodLabel(1100, 1500)).toBe('12th–15th c.');
    expect(periodLabel(-4500, -2500)).toBe('c. 4500–2500 BCE');
    expect(periodLabel(-75, 200)).toBe('c. 75 BCE–200 CE');
    expect(periodLabel(1500, 2026)).toBe('since 16th c.');
  });
});

describe('year counter at honest precision (C2)', () => {
  it('shows today, centuries, then rounded BCE dates, never a ticking single year', () => {
    expect(counterParts(2026)).toEqual(['today', '']);
    expect(counterParts(1617)).toEqual(['17th', 'century']);
    expect(counterParts(1)).toEqual(['1st', 'century']);
    expect(counterParts(-480)).toEqual(['c. 500', 'BCE']);
    expect(counterParts(-3880)).toEqual(['c. 4000', 'BCE']);
    for (let y = 1; y < 2000; y += 37) expect(counterParts(y)[0]).toMatch(/^\d+(st|nd|rd|th)$/);
  });
});

describe('flight length (B3)', () => {
  it('is 12–20 s, scaled by the number of distinct places', () => {
    expect(TimeMap.duration(0)).toBe(12);
    expect(TimeMap.duration(5)).toBe(13);
    expect(TimeMap.duration(10)).toBe(17);
    expect(TimeMap.duration(40)).toBe(20);
  });
});

describe('percentages (E1)', () => {
  it('largest-remainder rounding always adds up to 100', () => {
    expect(roundShares([9, 1, 1, 1])).toEqual([75, 9, 8, 8]);
    expect(roundShares([1, 1, 1])).toEqual([34, 33, 33]);
    expect(roundShares([2, 1])).toEqual([67, 33]);
    for (let n = 1; n <= 12; n++) {
      const v = Array.from({ length: n }, (_, i) => ((i * 7919) % 13) + 1);
      expect(roundShares(v).reduce((a, b) => a + b, 0)).toBe(100);
    }
    expect(roundShares([])).toEqual([]);
  });

  it('a mixed sentence lists every family and adds up to 100 (the 67+9+8+8 = 92 case)', async () => {
    const { words } = await resolveSentence('The admiral drank coffee and tea with sugar on a sofa', loader());
    const { stats } = originStats(words);
    expect(stats.reduce((a, s) => a + s.pct, 0)).toBe(100);
    const fams = new Set(words.filter((w) => w.status !== 'missing').map(wordFamily));
    expect(new Set(stats.map((s) => s.key))).toEqual(fams);
    expect(fams.has('sinotibetan')).toBe(true); // tea
  });

  it('words not in the data are left out and counted, never shown as "100% Unknown origin"', async () => {
    const { words } = await resolveSentence('asdf qwerty', loader());
    const { stats, notInData } = originStats(words);
    expect(stats).toEqual([]);
    expect(notInData).toBe(2);
  });
});

describe('families and colours (D)', () => {
  const required = ['germanic', 'italic', 'hellenic', 'celtic', 'semitic', 'indoiranian', 'sinotibetan', 'balto-slavic', 'uralic', 'turkic', 'austronesian', 'uto-aztecan', 'japonic', 'niger-congo', 'dravidian', 'pama-nyungan', 'mayan', 'quechuan', 'tai-kadai', 'austroasiatic'];

  it('every required family has its own named colour, and none of them is grey', () => {
    for (const f of required) {
      expect(KNOWN_FAMILIES).toContain(f);
      expect(familyColor(f)).not.toBe(familyColor('unknown'));
    }
  });

  it('the main family colours are far apart (any 8 together stay distinguishable)', () => {
    const oklab = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((u) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4));
      const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
      const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
      const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
      return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
    };
    const keys = [...required, 'imitative', 'unknown'];
    let min = Infinity;
    for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
      const a = oklab(familyColor(keys[i]));
      const b = oklab(familyColor(keys[j]));
      min = Math.min(min, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
    }
    expect(min).toBeGreaterThan(0.08);
  });

  it('Nahuatl, Guugu Yimithirr and Czech get their real family, not "Other"', async () => {
    expect(familyOfLang('nah', 'americas')).toBe('uto-aztecan');
    expect(familyOfLang('kky', 'australian')).toBe('pama-nyungan');
    const { words } = await resolveSentence('chocolate kangaroo robot', loader());
    expect(words.map((w) => familyLabel(wordFamily(w)))).toEqual(['Uto-Aztecan', 'Pama-Nyungan (Aboriginal Australian)', 'Balto-Slavic']);
  });

  it('card, legend and stats use the same name for a word', async () => {
    const { words } = await resolveSentence('robot', loader());
    const { stats } = originStats(words as ResolvedWord[]);
    expect(stats[0].label).toBe(familyLabel(wordFamily(words[0])));
  });
});

describe('"&" keeps its spaces (E6)', () => {
  it('"emojis & selfies" round-trips with the spaces around "&"', () => {
    const t = tokenize('emojis & selfies');
    expect(joinTokens(t)).toBe('emojis & selfies');
    expect(t.map((x) => x.norm)).toEqual(['emojis', null, 'selfies']);
  });
  it('other lone symbols too', () => {
    expect(joinTokens(tokenize('salt + pepper / bread'))).toBe('salt + pepper / bread');
  });
});
