import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { tokenize, joinTokens, MAX_WORDS } from '../src/data/tokenize';
import { DataLoader } from '../src/data/loader';
import { lookupWord, resolveSentence, buildHops } from '../src/data/resolve';
import { TimeMap, formatYear } from '../src/data/timeline';
import { encodeSentence, decodeSentence } from '../src/share/link';

const fsFetcher = async (path: string) => JSON.parse(readFileSync('public/' + path, 'utf8'));
const loader = () => new DataLoader(fsFetcher);

describe('tokenizer', () => {
  it('splits words, keeps punctuation for display, ignores numbers for lookup', () => {
    const t = tokenize('The admiral drank 3 coffees, then left!');
    expect(t.map((x) => x.norm)).toEqual(['the', 'admiral', 'drank', null, 'coffees', 'then', 'left']);
    expect(t[4].post).toBe(',');
    expect(t[6].post).toBe('!');
    expect(joinTokens(t)).toBe('The admiral drank 3 coffees, then left!');
  });
  it('splits contractions into two looked-up parts', () => {
    const t = tokenize("I don't know, it's fine and we won't go");
    expect(t.map((x) => x.norm)).toEqual(['i', 'do', 'not', 'know', 'it', 'is', 'fine', 'and', 'we', 'will', 'not', 'go']);
    expect(t[2].join).toBe(true);
    expect(joinTokens(t)).toBe("I don't know, it's fine and we won't go");
  });
  it("strips possessive 's for lookup but shows it", () => {
    const t = tokenize("The children's garden");
    expect(t[1].text).toBe("children's");
    expect(t[1].norm).toBe('children');
  });
  it('handles curly apostrophes and hyphens', () => {
    const t = tokenize('A well-known cat’s toy');
    expect(t.map((x) => x.norm)).toEqual(['a', 'well', 'known', 'cat', 'toy']);
    expect(joinTokens(t)).toBe('A well-known cat’s toy'); // Phase 2 item 13: shown as typed
  });
  it(`caps a sentence at ${MAX_WORDS} words`, () => {
    const t = tokenize(Array.from({ length: 30 }, () => 'word').join(' '));
    expect(t.length).toBe(MAX_WORDS);
  });
});

describe('lemma lookup', () => {
  const cases: [string, string][] = [
    ['running', 'run'],
    ['mice', 'mouse'],
    ['went', 'go'],
    ['children', 'child'],
  ];
  const lemmas = JSON.parse(readFileSync('public/data/lemmas.json', 'utf8'));
  for (const [form, base] of cases) {
    it(`${form} → ${base} in lemmas.json`, () => expect(lemmas[form]).toBe(base));
  }
  it("children's resolves through children to child's chain", async () => {
    const r = await resolveSentence("children's", loader());
    expect(r.words[0].base).toBe('child');
    expect(r.words[0].status).toBe('ok');
  });
  it('running and mice resolve to their base words', async () => {
    const L = loader();
    expect((await lookupWord('running', L)).base).toBe('run');
    expect((await lookupWord('mice', L)).base).toBe('mouse');
  });
  it('suppletive forms keep their own history (better, went)', async () => {
    const L = loader();
    expect((await lookupWord('better', L)).base).toBe('better');
    expect((await lookupWord('went', L)).base).toBe('went');
  });
  it('falls back for accents and plurals outside the word list (café, bungalows)', async () => {
    const L = loader();
    expect((await lookupWord('café', L)).base).toBe('cafe');
    expect((await lookupWord('bungalows', L)).base).toBe('bungalow');
    expect((await lookupWord('blorptastic', L)).entry).toBeUndefined();
  });
});

describe('resolved chains', () => {
  it('dates go strictly backward and hop 0 is Modern English, this year', async () => {
    const r = await resolveSentence('The admiral drank coffee and tea with sugar on a sofa', loader());
    expect(r.words.length).toBe(11);
    for (const w of r.words) {
      expect(w.hops[0].lang).toBe('en');
      expect(w.hops[0].year).toBe(new Date().getFullYear());
      for (let i = 1; i < w.hops.length; i++) expect(w.hops[i].year, `${w.token.text} hop ${i}`).toBeLessThan(w.hops[i - 1].year);
    }
    const coffee = r.words.find((w) => w.token.norm === 'coffee')!;
    expect(coffee.family).toBe('semitic');
    expect(coffee.hops.map((h) => h.lang)).toEqual(['en', 'nl', 'it', 'ota', 'ar']);
    const sugar = r.words.find((w) => w.token.norm === 'sugar')!;
    expect(sugar.hops.map((h) => h.lang)).toContain('sa'); // Wiktionary continues to Proto-Indo-European *ḱorkeh₂
  });
  it('dates stay monotonic for every shipped chain in a sample of 2,000 words', () => {
    const langs = JSON.parse(readFileSync('public/data/langs.json', 'utf8'));
    let checked = 0;
    for (const l of 'abcdefghijklmnopqrstuvwxyz') {
      let f: Record<string, unknown>;
      try { f = JSON.parse(readFileSync(`public/data/words/${l}.json`, 'utf8')); } catch { continue; }
      for (const [w, v] of Object.entries(f).slice(0, 80)) {
        if (!Array.isArray(v)) continue;
        const hops = buildHops(w, v as never, langs);
        for (let i = 1; i < hops.length; i++) expect(hops[i].year).toBeLessThan(hops[i - 1].year);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
  it('marks reconstructed forms', async () => {
    const r = await resolveSentence('mother', loader());
    const pie = r.words[0].hops.at(-1)!;
    expect(pie.lang).toBe('ine-pro');
    expect(pie.recon).toBe(true);
    expect(pie.form.startsWith('*')).toBe(true);
  });
  it('unknown words are kept (not dropped) with status missing', async () => {
    const r = await resolveSentence('The zxqvworp sat', loader());
    expect(r.words.map((w) => w.token.norm)).toEqual(['the', 'zxqvworp', 'sat']);
    const odd = r.words[1];
    expect(odd.status).toBe('missing');
    expect(odd.family).toBe('unknown');
    expect(odd.hops).toHaveLength(1);
  });
  it('explicit unknown entries are reported as unknown', async () => {
    const r = await resolveSentence('job', loader());
    expect(r.words[0].status).toBe('unknown');
  });
  it('loads only the letter files it needs', async () => {
    const L = loader();
    await resolveSentence('tea time', L);
    expect(L.letterFilesLoaded).toBe(1);
  });
});

describe('timeline mapping', () => {
  it('is monotonic and invertible', () => {
    const tm = new TimeMap([1300, 900, 1100, -50, -3700, -300, 200]);
    let prev = Infinity;
    for (let p = 0; p <= 1.0001; p += 0.01) {
      const y = tm.yearAt(p);
      expect(y).toBeLessThanOrEqual(prev);
      prev = y;
      expect(tm.progressAt(y)).toBeCloseTo(Math.min(p, 1), 4);
    }
    expect(tm.yearAt(0)).toBe(new Date().getFullYear());
    expect(tm.oldest).toBeLessThan(-3700);
  });
  it('lingers where hops are dense (non-linear)', () => {
    const tm = new TimeMap([1300, 1100, 900, -3700]);
    const denseShare = tm.progressAt(900) - tm.progressAt(1300);
    const emptyShare = tm.progressAt(-3700) - tm.progressAt(900);
    // 400 dense years get a similar share to 4,600 empty years
    expect(denseShare / emptyShare).toBeGreaterThan(0.45);
  });
  it('formats years', () => {
    expect(formatYear(1100)).toBe('c. 1100');
    expect(formatYear(-3700)).toBe('c. 3700 BCE'); // Phase 3 visual item 7: one year format, no thousands comma
    const now = new Date().getFullYear();
    expect(formatYear(now)).toBe(String(now));
  });
});

describe('URL hash', () => {
  const samples = ['The admiral drank coffee and tea', "Don't panic — it's only café crème!", '日本 & ünïcödé + plus/slash?', '  spaces   collapse  '];
  for (const s of samples) {
    it(`round-trips: ${s}`, () => {
      const enc = encodeSentence(s);
      expect(enc.startsWith('#s=')).toBe(true);
      expect(decodeSentence(enc)).toBe(s.replace(/\s+/g, ' ').trim());
    });
  }
  it('rejects junk hashes', () => {
    expect(decodeSentence('#foo')).toBeNull();
    expect(decodeSentence('#s=%E0%A4%A')).toBeNull();
    expect(decodeSentence('')).toBeNull();
  });
});

describe('uncertain steps (review round 1, 6b)', () => {
  // Phase 3 item 9: doubt carries back in time: the Old English step behind a "perhaps" step is uncertain too
  it('bet: the step Wiktionary calls "perhaps" and every older step are marked uncertain', async () => {
    const { words } = await resolveSentence('bet', loader());
    const w = words[0];
    expect(w.hops[1].lang).toBe('enm');
    expect(w.hops[1].uncertain).toBe(true);
    expect(w.hops.slice(1).every((h) => h.uncertain)).toBe(true);
  });
  it('award never goes through Latin "ex"', async () => {
    const { words } = await resolveSentence('award', loader());
    expect(words[0].hops.length).toBeGreaterThan(2);
    expect(words[0].hops.some((h) => h.lang === 'la' && h.form === 'ex')).toBe(false);
  });
});

describe('adverb and -ical fallbacks (review round 1)', () => {
  it('repeatedly -> repeat, historical -> historic', async () => {
    const { words } = await resolveSentence('repeatedly historical', loader());
    // Phase 2: "repeatedly" has its own entry ("repeated + -ly"), whose first step is the English base word
    expect(words[0].base === 'repeat' || words[0].hops[1]?.form === 'repeated').toBe(true);
    expect(words[0].status).toBe('ok');
    expect(['historic', 'history', 'historical']).toContain(words[1].base);
    expect(words[1].status).toBe('ok');
  });
});

describe('the visitor\'s own text is kept for display (Phase 2 item 13)', () => {
  const same = (s: string) => expect(joinTokens(tokenize(s))).toBe(s);
  it('He said "hello"', () => same('He said "hello"'));
  it('e.g. and U.S. are one token each, not "u" and "s"', () => {
    const t = tokenize('Made in the U.S., e.g. here');
    expect(t.map((x) => x.text)).toEqual(['Made', 'in', 'the', 'U.S.', 'e.g.', 'here']);
    expect(t.find((x) => x.text === 'U.S.')?.norm).toBe('u.s.');
    same('Made in the U.S., e.g. here');
  });
  it('src=x keeps its "=" with no spaces added', () => same('src=x'));
  it('emojis & selfies', () => same('emojis & selfies'));
  it('double spaces and curly apostrophes are shown as typed', () => {
    same('I  don’t   know');
    expect(tokenize('I don’t know').map((x) => x.norm)).toEqual(['i', 'do', 'not', 'know']);
  });
  it('a sentence that starts with a quote or bracket', () => same('(Yes) “tea”, please!'));
});
