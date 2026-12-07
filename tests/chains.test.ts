// Golden-word tests: the shipped data (public/data, after overrides) must give the expected language sequences.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { isHyphenAffix } from '../scripts/lib/affix.mjs';

type Hop = [string, string, string, string?];
const golden: Record<string, string[]> = JSON.parse(readFileSync('tests/golden.json', 'utf8'));
delete (golden as Record<string, unknown>)._about;
const langs: Record<string, unknown> = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));

type Entry = Hop[] | string | { kind: string; note: string } | { c: string[]; n?: string } | { s: { l: string; p: string; e?: Entry; v?: string }[] };
// Phase 3: a spelling with several everyday meanings ships them all ({s: [...]}): the first is the everyday one
function chainOf(word: string): Hop[] {
  const file = JSON.parse(readFileSync(`public/data/words/${word[0]}.json`, 'utf8'));
  let v = file[word];
  for (let i = 0; v && !Array.isArray(v) && Array.isArray(v.s) && i < 3; i++) v = v.s[0].e ?? chainOf(v.s[0].v);
  return v;
}
function matches(hops: Hop[], expected: string[]): boolean {
  let i = 0;
  for (const h of hops) if (i < expected.length && expected[i].split('|').includes(h[0])) i++;
  return i === expected.length;
}

describe('golden etymologies (40 words)', () => {
  it('has 40 golden words', () => expect(Object.keys(golden)).toHaveLength(40));
  for (const [word, expected] of Object.entries(golden)) {
    it(`${word}: ${expected.join(' → ')}`, () => {
      const hops = chainOf(word);
      expect(Array.isArray(hops), `${word} has a chain`).toBe(true);
      expect(matches(hops, expected), `${word} got ${hops.map((h) => h[0]).join(' → ')}`).toBe(true);
    });
  }
});

describe('shipped data integrity', () => {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  it('every hop uses a language code present in langs.json, with a valid relation', () => {
    for (const l of letters) {
      let file: Record<string, Entry>;
      try { file = JSON.parse(readFileSync(`public/data/words/${l}.json`, 'utf8')); } catch { continue; }
      const all: [string, Entry][] = [];
      for (const [w, v] of Object.entries(file)) {
        if (v && typeof v === 'object' && !Array.isArray(v) && 's' in v) {
          expect(v.s.length, w).toBeGreaterThan(1);
          for (const x of v.s) {
            expect(x.l.length, w).toBeGreaterThan(0);
            if (x.e !== undefined) all.push([w, x.e]);
            else expect(typeof x.v, w).toBe('string');
          }
        } else all.push([w, v]);
      }
      for (const [w, v] of all) {
        if (typeof v === 'string') { expect(['unknown', 'imitative']).toContain(v); continue; }
        if (v && typeof v === 'object' && !Array.isArray(v) && 'c' in v) { expect(v.c.length, w).toBeGreaterThan(1); continue; }
        if (!Array.isArray(v)) { expect(['unknown', 'imitative', 'note', 'name', 'abbr']).toContain((v as { kind: string }).kind); expect((v as { note: string }).note.length).toBeGreaterThan(0); continue; }
        for (const h of v) {
          expect(langs[h[0]], `${w}: ${h[0]}`).toBeTruthy();
          // relation, then "~" (ultimately: steps skipped) and "?" (uncertain) flags
          expect(h[2]).toMatch(/^(inh|bor|root|cal)~?\??$/);
          // review round 1 (6a): never a prefix or suffix as an ancestor (reconstructed roots like *bʰer- are fine)
          if (h[2] !== 'root') expect(isHyphenAffix(h[1]), `${w}: ${h[1]}`).toBe(false);
          expect(h[1].length).toBeGreaterThan(0);
        }
      }
    }
  });
});
