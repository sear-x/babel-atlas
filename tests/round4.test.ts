import { describe, expect, it } from 'vitest';
import { CVD_MIN, INK_MIN, KNOWN_FAMILIES, cvdDistance, inkDistance, paletteFor } from '../src/ui/families';

const minGap = (p: Map<string, string>) => {
  const v = [...p.values()];
  let m = Infinity;
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) m = Math.min(m, inkDistance(v[i], v[j]));
  return m;
};

const minCvdGap = (p: Map<string, string>) => {
  const v = [...p.values()];
  let m = Infinity;
  for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) m = Math.min(m, cvdDistance(v[i], v[j]));
  return m;
};

describe('family colours in one sentence stay apart (review round 4, item 3)', () => {
  it('Germanic and Uto-Aztecan, both blue in the fixed table, get clearly different inks', () => {
    const p = paletteFor(['germanic', 'germanic', 'uto-aztecan']);
    expect(p.get('germanic')).toBe('#69b7ff'); // the commonest family keeps its own colour
    expect(inkDistance(p.get('germanic')!, p.get('uto-aztecan')!)).toBeGreaterThanOrEqual(INK_MIN);
  });

  it(`every pair of families (${(KNOWN_FAMILIES.length * (KNOWN_FAMILIES.length - 1)) / 2} pairs) is at least ${INK_MIN} apart`, () => {
    let worst = Infinity;
    for (let i = 0; i < KNOWN_FAMILIES.length; i++)
      for (let j = i + 1; j < KNOWN_FAMILIES.length; j++) worst = Math.min(worst, minGap(paletteFor([KNOWN_FAMILIES[i], KNOWN_FAMILIES[j]])));
    expect(worst).toBeGreaterThanOrEqual(INK_MIN);
  });

  it('any 3 to 6 families together (2,000 random sets) stay at least that far apart; unknown stays grey', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 2000; k++) {
      const n = 3 + Math.floor(rnd() * 4);
      const set = new Set<string>();
      while (set.size < n) set.add(KNOWN_FAMILIES[Math.floor(rnd() * KNOWN_FAMILIES.length)]);
      const p = paletteFor([...set]);
      expect(minGap(p), [...set].join(',')).toBeGreaterThanOrEqual(INK_MIN);
      if (set.has('unknown')) expect(p.get('unknown')).toBe('#8a8578');
    }
  });

  it('Balto-Slavic and Sino-Tibetan are clearly different, also to colour-blind eyes (Phase 2 item 11)', () => {
    const p = paletteFor(['balto-slavic', 'sinotibetan']);
    expect(inkDistance(p.get('balto-slavic')!, p.get('sinotibetan')!)).toBeGreaterThanOrEqual(INK_MIN);
    expect(cvdDistance(p.get('balto-slavic')!, p.get('sinotibetan')!)).toBeGreaterThanOrEqual(CVD_MIN);
    const q = paletteFor(['germanic', 'italic', 'balto-slavic', 'sinotibetan', 'semitic']);
    expect(minCvdGap(q)).toBeGreaterThanOrEqual(CVD_MIN);
  });

  // six rare families at once can run out of inks that colour-blind eyes tell apart: there, at least 99%
  it('colour-blind views (protan, deutan, tritan): every pair and every random set of 3 to 5 stay apart; sets of 6 at least 99%', () => {
    for (let i = 0; i < KNOWN_FAMILIES.length; i++)
      for (let j = i + 1; j < KNOWN_FAMILIES.length; j++) {
        const s = [KNOWN_FAMILIES[i], KNOWN_FAMILIES[j]];
        expect(minCvdGap(paletteFor(s)), s.join(',')).toBeGreaterThanOrEqual(CVD_MIN);
      }
    let seed = 11, six = 0, sixFail = 0;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 2000; k++) {
      const n = 3 + Math.floor(rnd() * 4);
      const set = new Set<string>();
      while (set.size < n) set.add(KNOWN_FAMILIES[Math.floor(rnd() * KNOWN_FAMILIES.length)]);
      const ok = minCvdGap(paletteFor([...set])) >= CVD_MIN;
      if (n < 6) expect(ok, [...set].join(',')).toBe(true);
      else { six++; if (!ok) sixFail++; }
    }
    expect(sixFail / six).toBeLessThanOrEqual(0.01);
  });

  it('a family missing from the table also gets a separate ink', () => {
    expect(minGap(paletteFor(['germanic', 'kiowa-tanoan', 'yuman', 'phrygian']))).toBeGreaterThanOrEqual(INK_MIN);
  });
});

// ---------- item 4a: how the words came into English ----------
import { readFileSync } from 'node:fs';
import { resolveSentence } from '../src/data/resolve';
import { DataLoader } from '../src/data/loader';
import { depthStats, entryStats } from '../src/ui/entry';
import { wordInks } from '../src/ui/families';

const fsFetcher = async (path: string) => JSON.parse(readFileSync('public/' + path, 'utf8'));
const loader = () => new DataLoader(fsFetcher);
const line = (rows: { n: number; text: string }[]) => rows.map((r) => `${r.n} ${r.text}`).join(' · ');

describe('how each word entered English (review round 4, item 4)', () => {
  it('an all-native sentence: every word inherited from Old English, and how far back they go', async () => {
    const { words } = await resolveSentence('I went to the shop and bought some bread and milk', loader());
    expect(line(entryStats(words))).toBe('11 inherited from Old English');
    // Phase 2: "the" stops at Old English þē in its own entry (the older steps belong to sē), so 10 go deeper
    const depth = depthStats(words);
    expect(depth.reduce((a, d) => a + d.n, 0)).toBeGreaterThanOrEqual(9);
    expect(depth[0].langName).toBe('Proto-Indo-European');
  });

  it('borrowings: "via" when the chain goes further back, "from" when it ends there', async () => {
    const { words } = await resolveSentence('The admiral drank coffee and tea with sugar on a sofa', loader());
    const l = line(entryStats(words));
    expect(l).toMatch(/^6 inherited from Old English/);
    expect(l).toContain('2 via Old French'); // admiral, sugar
    expect(l).toContain('2 via Dutch'); // coffee, tea
    expect(l).toContain('1 via French'); // sofa
    // Phase 2: Wiktionary's entry for happy stops at Middle English happy ("perhaps an alteration of happen");
    // the Old Norse link is only a "possibly related" remark, so it is no longer shown as the source
    const h = await resolveSentence('She was happy', loader());
    expect(line(entryStats(h.words))).toContain('inherited from Middle English');
  });

  it('words of one family get distinct inks; function words keep the family colour', async () => {
    const { words } = await resolveSentence('I went to the shop and bought some bread and milk', loader());
    const inks = wordInks(words);
    const content = words.map((w, i) => (w.isFunction ? null : inks[i])).filter(Boolean);
    expect(new Set(content).size).toBe(content.length);
    words.forEach((w, i) => w.isFunction && expect(inks[i]).toBe('#69b7ff'));
  });
});

describe('Phase 2 item 18: family colours used as text', () => {
  it('every family colour, as text, reads at 4.5:1 or better on the page ink, even dimmed', async () => {
    const { textInk, inkContrast, TEXT_DIM, familyColor, KNOWN_FAMILIES } = await import('../src/ui/families');
    const lows: string[] = [];
    for (const f of KNOWN_FAMILIES) {
      const c = textInk(familyColor(f));
      if (inkContrast(c, TEXT_DIM) < 4.5) lows.push(`${f} ${c} ${inkContrast(c, TEXT_DIM).toFixed(2)}`);
    }
    expect(lows).toEqual([]);
    // the darker inks really are lightened, and inks that already pass are left alone
    expect(textInk('#b552d9')).not.toBe('#b552d9');
    expect(textInk('#f4e35f')).toBe('#f4e35f');
  });
});
