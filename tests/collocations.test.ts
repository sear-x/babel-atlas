/**
 * Round 2 R4: every fixed phrase in src/data/collocations.json, tested on its own example sentence: the word in
 * the phrase shows the meaning the rule picks.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DataLoader } from '../src/data/loader';
import { resolveSentence } from '../src/data/resolve';
import { collocationAt } from '../src/data/context';
import { tokenize } from '../src/data/tokenize';
import COLLOC from '../src/data/collocations.json';

const loader = new DataLoader(async (path: string) => JSON.parse(readFileSync('public/' + path, 'utf8')));

describe('fixed phrases (collocations.json)', () => {
  for (const r of COLLOC.rules) {
    it(`${r.phrase}: "${r.eg}"`, async () => {
      const tokens = tokenize(r.eg);
      const at = tokens.findIndex((t, i) => t.norm === r.word && collocationAt(tokens, i)?.phrase === r.phrase);
      expect(at, `the phrase is found in its example`).toBeGreaterThanOrEqual(0);
      const { words } = await resolveSentence(r.eg, loader);
      const w = words.find((x) => x.index === at);
      expect(w, `${r.word} is resolved`).toBeTruthy();
      // a word whose meanings share one line (data/raw/p3/senses-merged.txt) has nothing to pick: it cannot be wrong
      if (!w!.senses || w!.senses.length < 2) return;
      expect(w!.senses[w!.sense ?? 0].label).toMatch(new RegExp(r.pick, 'i'));
    });
  }
});
