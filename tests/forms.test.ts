// Phase 2 item 17: old forms are written so that every device can show them
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { formHtml, hopFormText } from '../src/ui/forms';
import { DataLoader } from '../src/data/loader';
import { lookupWord, buildHops } from '../src/data/resolve';
import type { LangTable, RawHop } from '../src/data/types';

describe('sub- and superscripts in reconstructions are small ordinary digits', () => {
  it('*h₂enk- and *bʰer- and hiⁿdūš', () => {
    expect(formHtml('*h₂enk-')).toBe('*h<sub>2</sub>enk-');
    expect(formHtml('hiⁿdūš')).toBe('hi<sup>n</sup>dūš');
    expect(formHtml('*bʰer-')).toBe('*bʰer-'); // ʰ is a letter of its own (in the Latin Extended font), not a superscript digit
    expect(formHtml('a<b')).toBe('a&lt;b');
  });
});

describe('rare scripts carry a transliteration from the entry text', () => {
  const loader = new DataLoader(async (p: string) => JSON.parse(readFileSync('public/' + p, 'utf8')));
  const hopsOf = async (w: string) => {
    const { base, entry } = await lookupWord(w, loader);
    return buildHops(base ?? w, entry as RawHop[], (await loader.langs()) as LangTable);
  };
  // (was cyrus; since the planner's review A4 a personal name has no journey, so another Old Persian word)
  it('hindu: Old Persian 𐏃𐎡𐎯𐎢𐏁 is shown as hiⁿdūš', async () => {
    const h = (await hopsOf('hindu')).find((x) => x.lang === 'peo');
    expect(h?.tr).toBe('hiⁿdūš');
    expect(hopFormText(h!)).toBe('hiⁿdūš');
  });
  it('choice: Gothic 𐌺𐌰𐌿𐍃𐌾𐌰𐌽 is shown as kausjan', async () => {
    expect((await hopsOf('choice')).find((x) => x.lang === 'got')?.tr).toBe('kausjan');
  });
  it("every rare-script form in the data has a transliteration", () => {
    let rare = 0, withTr = 0;
    for (const f of 'abcdefghijklmnopqrstuvwyz'.split('')) {
      let d: Record<string, unknown>;
      try { d = JSON.parse(readFileSync(`public/data/words/${f}.json`, 'utf8')); } catch { continue; }
      for (const v0 of Object.values(d)) for (const v of (Array.isArray(v0) ? [v0] : (v0 as { s?: { e?: unknown }[] })?.s?.map((s) => s.e) ?? [])) if (Array.isArray(v)) for (const h of v as RawHop[]) if (/[\u{10000}-\u{1FFFF}]/u.test(h[1])) { rare++; if (h[5]) withTr++; }
    }
    expect(rare).toBeGreaterThan(50);
    expect(rare - withTr).toBe(0); // Phase 3 visual item 9: every one (Carthage was the one missing)
  });
});
