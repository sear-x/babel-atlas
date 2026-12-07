// Milestone 1: meaning in context without a language model: the number slot of the fixed phrases, the phrases
// added from the fresh-sentence misses, and the tap-to-switch marker's order.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DataLoader } from '../src/data/loader';
import { resolveSentence } from '../src/data/resolve';
import { collocationAt } from '../src/data/context';
import { tokenize } from '../src/data/tokenize';
import { altMarker, nextSense } from '../src/ui/atlas';

const loader = new DataLoader(async (path: string) => JSON.parse(readFileSync('public/' + path, 'utf8')));
/** the meaning label shown for `word` in `sentence` */
async function meaning(sentence: string, word: string): Promise<string> {
  const { words } = await resolveSentence(sentence, loader);
  const w = words.find((x) => x.token.norm === word);
  return w?.senses?.[w.sense ?? 0].label ?? '(one meaning)';
}

describe('fixed phrases: a number written in digits fills the "#" slot', () => {
  it('"10 bucks" is found as a phrase; a number does not vanish between two words', () => {
    const t = tokenize('I owe you 10 bucks.');
    expect(collocationAt(t, t.findIndex((x) => x.norm === 'bucks'))?.pick.source).toBe('dollar');
    // "you bucks" would have read as subject + verb: the number keeps them apart
    const u = tokenize('We had 2 row boats.');
    expect(collocationAt(u, u.findIndex((x) => x.norm === 'row'))).toBeNull();
  });
});

describe('everyday phrases pick the meaning (the fresh-sentence misses)', () => {
  const cases: [string, string, RegExp][] = [
    ['I owe you 10 bucks.', 'bucks', /dollar/],
    ['Book a table and bring ten bucks', 'bucks', /dollar/],
    ['Book a table and bring ten bucks', 'book', /reserve/],
    ['Can we book a room?', 'book', /reserve/],
    ['I had a light lunch.', 'light', /not heavy/],
    ['Turn on the light.', 'light', /brightness/],
    ['A minute detail was missed.', 'minute', /small/],
    ['The mean temperature rose.', 'mean', /average/],
    ['Please hand in your homework.', 'hand', /give/],
    ['Do not point at the map.', 'point', /indicate/],
    ['The point at which it fails.', 'point', /dot/],
    ['They had a row.', 'row', /argument/],
    ['They had a row of beans.', 'row', /line/],
    ['We met last march.', 'march', /month/],
    ['We met in March.', 'march', /month/],
    ['The soldiers march at dawn.', 'march', /walk/],
    ['A good deal of time.', 'deal', /amount/],
    ['Take a rest.', 'rest', /relax/],
  ];
  for (const [s, w, re] of cases) it(`${s} → ${w}: ${re.source}`, async () => expect(await meaning(s, w)).toMatch(re));
});

describe('the marker after a word with several meanings', () => {
  it('goes through the meanings in order and round again', () => {
    expect([0, 1, 2].map((k) => nextSense(k, 3))).toEqual([1, 2, 0]);
    expect(nextSense(0, 2)).toBe(1);
    expect(nextSense(1, 2)).toBe(0);
  });
  it('is drawn for a word with other meanings, names both meanings, and is absent otherwise', async () => {
    const { words } = await resolveSentence('I had a light lunch.', loader);
    const light = words.find((w) => w.token.norm === 'light')!;
    const html = altMarker(light);
    expect(html).toContain(`data-alt="${light.index}"`);
    expect(html).toContain('data-next="2"'); // shown: 1 "not heavy"; next: 2 "to set alight"
    expect(html).toMatch(/not heavy.*meaning 2 of 3.*set alight/);
    expect(altMarker(words.find((w) => w.token.norm === 'lunch')!)).toBe('');
  });
  it('the switched meaning has another origin (light: Old English lēoht "bright" and "not heavy" differ beyond it)', async () => {
    const a = await resolveSentence('light', loader, { senses: new Map([[0, 0]]) });
    const b = await resolveSentence('light', loader, { senses: new Map([[0, 2]]) });
    expect(a.words[0].senses?.[a.words[0].sense ?? 0].label).not.toBe(b.words[0].senses?.[b.words[0].sense ?? 0].label);
  });
});
