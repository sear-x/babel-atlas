import { describe, expect, it } from 'vitest';
import { affixSkips, isAffixTerm, isHyphenAffix } from '../scripts/lib/affix.mjs';

// Review round 1, item 6a: a chain must never follow a prefix or suffix as its root.
describe('affix rule (data build)', () => {
  it('recognises prefixes and suffixes, but not reconstructed roots', () => {
    expect(isHyphenAffix('ex-')).toBe(true);
    expect(isHyphenAffix('-tiō')).toBe(true);
    expect(isHyphenAffix('*-teh₂ts')).toBe(true);
    expect(isHyphenAffix('*bʰer-')).toBe(false); // PIE root, not a prefix
    expect(isHyphenAffix('wardare')).toBe(false);
    expect(isAffixTerm('ex')).toBe(true); // stored without its hyphen in the dataset
    expect(isAffixTerm('ἐκ')).toBe(true);
    expect(isAffixTerm('teneō')).toBe(false);
  });

  it('award: "from ex- + wardare" follows wardare, never Latin ex', () => {
    const edges = [
      ['inh', '', 'Middle English', 'awarden', 0],
      ['der', '', 'Anglo-Norman', 'awarder', 1],
      ['der', '', 'Latin', 'ex', 0, 'G1'],
      ['der', '', 'Medieval Latin', 'wardare', 1, 'G1'],
    ];
    expect([...affixSkips(edges)]).toEqual([2]);
  });

  it('skips a whole breakdown when no part is a recorded ancestor', () => {
    const edges = [
      ['der', '', 'Latin', 'addō', 1],
      ['rel', '', 'Latin', 'ad', 0, 'G2'],
      ['rel', '', 'Latin', 'dō', 1, 'G2'],
    ];
    expect([...affixSkips(edges)].sort()).toEqual([1, 2]);
  });

  it('leaves edges outside a breakdown alone', () => {
    expect(affixSkips([['inh', '', 'Old English', 'in', 0]]).size).toBe(0);
  });
});
