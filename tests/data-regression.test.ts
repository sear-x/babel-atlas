// Phase 2 data regression tests (PLAN.md P2.3 items 2 and 3). They read the shipped data in public/data,
// so run `npm run data` first when the data changes.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DataLoader } from '../src/data/loader';
import { lookupWord, originFamily, resolveToken } from '../src/data/resolve';
import type { Hop } from '../src/data/types';

const fsFetcher = async (path: string) => JSON.parse(readFileSync('public/' + path, 'utf8'));
const loader = new DataLoader(fsFetcher);

// Phase 3: through the real resolver, word alone (a word with several meanings shows its everyday one)
async function chain(word: string): Promise<{ base: string | null; hops: Hop[] | null; note: string | null; parts?: string[]; nameLike?: string }> {
  const w = await resolveToken({ text: word, norm: word, join: false, pre: '', post: '' }, 0, loader);
  const { entry } = await lookupWord(word, loader);
  const parts = entry && typeof entry === 'object' && !Array.isArray(entry) && 'c' in entry ? (entry as { c: string[] }).c : undefined;
  if (w.status === 'ok') return { base: w.base, hops: w.hops.slice(1), note: null };
  if (w.status === 'missing') return { base: w.base, hops: null, note: null, parts };
  return { base: w.base, hops: null, note: w.note ?? w.status, ...(w.nameLike ? { nameLike: w.nameLike } : {}) };
}
const codes = (h: Hop[] | null) => (h ?? []).map((x) => x.lang);
const forms = (h: Hop[] | null) => (h ?? []).map((x) => x.form).join(' | ');

describe('review examples (P2.1): each word gets its own history, not a homograph\'s or a lookalike\'s', () => {
  it('mum (mother) does not lead to Egyptian mummies', async () => {
    const c = await chain('mum');
    expect(codes(c.hops).some((l) => ['ar', 'fa', 'egy', 'cop', 'la-med'].includes(l))).toBe(false);
    expect(c.note ?? '').toMatch(/mam|mummy/);
  });
  it('email is electronic mail, not enamel', async () => {
    const c = await chain('email');
    expect(forms(c.hops)).not.toMatch(/esmail|émail|smalt/i);
    // Phase 2 review fix 2: email now follows mail (Old French male, from Frankish *malhu, "bag"), the
    // history of the post, not enamel's (Frankish *smaltjan)
    expect(c.hops?.[0].form).toBe('mail');
    expect(c.hops?.[0].gloss).toMatch(/electronic mail/);
    expect(forms(c.hops)).toMatch(/malhu/);
  });
  it('date: one etymology only (calendar date from Latin data), not glued to the fruit', async () => {
    const c = await chain('date');
    expect(forms(c.hops)).toMatch(/data/);
    expect(forms(c.hops)).not.toMatch(/δάκτυλος|daktyl/);
  });
  it('radio, mac and goodbye are explained as English shortenings', async () => {
    const radio = await chain('radio');
    expect(radio.hops?.[0].form).toBe('radiotelegraphy'); // Phase 2 review fix 2: the note leads on to the word's journey
    expect(radio.hops?.[0].gloss).toMatch(/short for radiotelegraphy/);
    expect((await chain('mac')).note).toMatch(/shortening/i);
    expect((await chain('goodbye')).note).toMatch(/God be with (ye|you)/);
  });
  it('riding is the English word (ride + -ing), not a borrowing', async () => {
    const c = await chain('riding');
    expect(c.hops?.[0]?.lang).toBe('enm');
    expect(c.hops?.every((h) => h.rel === 'inh' || h.rel === 'root')).toBe(true);
  });
  it('den is the lair, not the denarius abbreviation', async () => {
    const c = await chain('den');
    expect(codes(c.hops)).toEqual(expect.arrayContaining(['enm', 'ang']));
    expect(codes(c.hops)).not.toContain('la');
  });
  it('lose is native (Old English losian), not a loan', async () => {
    const c = await chain('lose');
    expect(codes(c.hops).slice(0, 2)).toEqual(['enm', 'ang']);
    expect(codes(c.hops).some((l) => /^(la|fro|xno|non)$/.test(l))).toBe(false);
  });
  it('summer is the season, not the beam from Greek sagma', async () => {
    const c = await chain('summer');
    expect(codes(c.hops)).toContain('ang');
    expect(codes(c.hops)).not.toContain('grc');
  });
  it('must, rumble, tickle, groin, link stay on their own English line', async () => {
    for (const w of ['must', 'rumble', 'tickle', 'groin', 'link']) {
      const c = await chain(w);
      expect(c.hops?.[0]?.lang, w).toBe('enm');
      expect(codes(c.hops).some((l) => /^(la|la-.+|grc|fro|fr|xno|ar)$/.test(l)), `${w}: ${codes(c.hops).join(' > ')}`).toBe(false);
    }
  });
  it('champ resolves to champion; messing to mess', async () => {
    // phase 2 re-check: champ is shown as "clipping of champion" followed by champion's own history
    const c = await chain('champ');
    expect(c.base === 'champion' || forms(c.hops).startsWith('champion')).toBe(true);
    expect(codes(c.hops)).toContain('fro');
    // Phase 3 item 2 (data/inflections.json): messing is decided as the verb mess, and shows its history
    expect(forms((await chain('messing')).hops)).toBe(forms((await chain('mess')).hops));
  });
  it('kennel: nothing after Proto-Indo-European (no Sumerian)', async () => {
    const c = await chain('kennel');
    expect(codes(c.hops)).not.toContain('sux');
    const pie = codes(c.hops).indexOf('ine-pro');
    expect(pie === -1 || pie === codes(c.hops).length - 1).toBe(true);
  });
  it('whisky is a Gaelic word modelled on Latin aqua vitae, not a Latin word', async () => {
    const c = await chain('whisky');
    expect(['gd', 'ga']).toContain(c.hops?.[0]?.lang);
    const lat = c.hops?.find((h) => h.lang === 'la-med');
    expect(lat?.rel ?? 'cal').toBe('cal');
  });
  it('happy is inherited from Middle English, not borrowed from Old Norse', async () => {
    const c = await chain('happy');
    expect(c.hops?.[0]?.lang).toBe('enm');
    expect(c.hops?.[0]?.rel).toBe('inh');
  });
});

describe('family colour: one rule (P2.3 item 2)', () => {
  const fam = async (w: string) => originFamily([{ rel: 'now' } as Hop, ...((await chain(w)).hops ?? [])]).family;
  it('whisky → Celtic', async () => expect(await fam('whisky')).toBe('celtic'));
  it('happy → Germanic', async () => expect(await fam('happy')).toBe('germanic'));
  it('coffee → Semitic', async () => expect(await fam('coffee')).toBe('semitic'));
  it('chocolate → Uto-Aztecan', async () => expect(await fam('chocolate')).toBe('uto-aztecan'));
  it('philosophy → Hellenic', async () => expect(await fam('philosophy')).toBe('hellenic'));
  it('street → Italic', async () => expect(await fam('street')).toBe('italic'));
  // Phase 2 review fix 1: an "ultimately" step is real ancestry with steps skipped, so it decides the colour
  it('sofa → Semitic (French, ultimately Arabic)', async () => expect(await fam('sofa')).toBe('semitic'));
  it('magazine → Semitic, hurricane → Arawakan', async () => {
    expect(await fam('magazine')).toBe('semitic');
    expect(await fam('hurricane')).toBe('arawakan');
  });
  it('the admiral sentence: admiral, coffee and sofa Semitic (27%), sugar Indo-Iranian, tea Sino-Tibetan', async () => {
    const { resolveSentence } = await import('../src/data/resolve');
    const { originStats } = await import('../src/ui/families');
    const { words } = await resolveSentence('The admiral drank coffee and tea with sugar on a sofa', loader);
    const f = (t: string) => words.find((w) => w.token.norm === t)!.family;
    expect(['admiral', 'coffee', 'sofa'].map(f)).toEqual(['semitic', 'semitic', 'semitic']);
    expect(f('sugar')).toBe('indoiranian');
    expect(f('tea')).toBe('sinotibetan');
    expect(originStats(words).stats.find((s) => s.family === 'semitic')?.pct).toBe(27);
  });
});

describe('Phase 2 review fix 2: a note that names one base word carries that word’s journey', () => {
  const first = async (w: string) => (await chain(w)).hops?.[0];
  it('photo: photograph, then the part it keeps, photo- (Greek φῶς, light), never -graph (γράφω)', async () => {
    const c = await chain('photo');
    expect(c.hops?.[0].form).toBe('photograph');
    expect(c.hops?.[0].gloss).toMatch(/clipping of photograph/);
    expect(c.hops?.[1].form).toBe('photo-');
    expect(forms(c.hops)).toMatch(/φῶς/);
    expect(forms(c.hops?.slice(1) ?? null)).not.toMatch(/γράφω|graph/);
    expect(codes(c.hops)).not.toContain('la');
  });
  it('radio: radiotelegraphy, then the part it keeps, radio- (Latin radius), never French télégraphe', async () => {
    const c = await chain('radio');
    expect(c.hops?.[0].form).toBe('radiotelegraphy');
    expect(c.hops?.[1].form).toBe('radio-');
    expect(forms(c.hops)).toMatch(/radius/);
    expect(forms(c.hops?.slice(1) ?? null)).not.toMatch(/télégraphe|telegraph/);
    expect(codes(c.hops)).not.toContain('fr');
  });
  // Phase 3 round 1: the entry gives telephone < French téléphone, built from Greek τῆλε + φωνή; the head φωνή
  // (sound) carries the line and τῆλε is named beside it, never drawn as a step (data/fixes-p3.json)
  it('phone follows telephone and French téléphone to Greek φωνή (sound), never through τῆλε (far)', async () => {
    const c = await chain('phone');
    expect(c.hops?.[0].form).toBe('telephone');
    expect(c.hops?.[1].form).toBe('téléphone');
    expect(forms(c.hops)).toMatch(/φωνή/);
    expect(c.hops?.map((h) => h.form)).not.toContain('τῆλε');
  });
  it('bus: omnibus, the Latin word for “for all” (its -bus is a Latin ending, not an English part)', async () => {
    const c = await chain('bus');
    expect(c.hops?.[0].form).toBe('omnibus');
    expect(codes(c.hops)).toContain('la');
    expect(forms(c.hops)).toMatch(/omnis/);
  });
  it('other clippings keep their part too: kilo → kilo-, goalie → goal, het → hetero-, tech → techno-', async () => {
    expect((await chain('kilo')).hops?.[1].form).toBe('kilo-');
    expect((await chain('goalie')).hops?.[1].form).toBe('goal');
    expect((await chain('het')).hops?.[1].form).toBe('hetero-');
    expect((await chain('tech')).hops?.[1].form).toBe('techno-');
  });
  // Phase 3 item 7 replaces the Phase 2 rule (a compound followed its head word): both parts are drawn
  it('compounds are drawn through all their parts: weekend = week + end, girlfriend = girl + friend, website = web + site', async () => {
    expect((await chain('weekend')).parts).toEqual(['week', 'end']);
    expect((await chain('girlfriend')).parts).toEqual(['girl', 'friend']);
    expect((await chain('website')).parts).toEqual(['web', 'site']);
  });
  it('plane follows aeroplane, never the other part of air + plane', async () => {
    const c = await chain('plane');
    expect(c.hops?.[0].form).toBe('aeroplane');
    expect(forms(c.hops)).not.toMatch(/aire|āēr/);
  });
  it('insurance names ensurance; unit follows unity; van follows caravan', async () => {
    expect((await first('insurance'))?.form).toBe('ensurance');
    expect((await first('unit'))?.form).toBe('unity');
    expect((await first('van'))?.form).toBe('caravan');
  });
  it('true notes stay notes: goodbye, jazz, names and initialisms', async () => {
    for (const w of ['goodbye', 'jazz', 'tv', 'uk', 'mr', 'dr', 'ufc', 'paul', 'henry']) {
      const c = await chain(w);
      expect(c.hops === null || c.hops.length === 0, w).toBe(true);
    }
  });
  it('mum stays a note: mam is a clipping of mama (baby talk), and the only mummy in the data is the Egyptian one', async () => {
    const c = await chain('mum');
    expect(c.hops === null || c.hops.length === 0).toBe(true);
    expect(c.note ?? '').toMatch(/mam/);
  });
});

describe('coverage (P2.1): words that used to be missing now resolve', () => {
  for (const w of ['movie', 'photo', 'jazz', 'percent', 'unless', 'require', 'suggest', 'temperature', 'insurance', 'zombie'])
    it(w, async () => {
      const c = await chain(w);
      expect(c.hops !== null || (c.note ?? '').length > 0, `${w} has a chain or a stated origin`).toBe(true);
    });
  for (const [uk, us] of [['colour', 'color'], ['favourite', 'favorite'], ['labour', 'labor'], ['realise', 'realize'], ['programme', 'program']])
    it(`${uk} / ${us} both resolve, to the same history`, async () => {
      const a = await chain(uk), b = await chain(us);
      expect(a.hops?.length, uk).toBeGreaterThan(0);
      expect(b.hops?.length, us).toBeGreaterThan(0);
      expect(codes(a.hops)).toEqual(codes(b.hops));
    });
});

describe('automatic flags (P2.3 item 3): zero, or individually whitelisted with a reason', () => {
  const flags: { word: string; flags: string[] }[] = JSON.parse(readFileSync('data/flags.json', 'utf8'));
  const wl: Record<string, { flags: string[]; reason: string }> = JSON.parse(readFileSync('data/flag-whitelist.json', 'utf8'));
  delete (wl as Record<string, unknown>)._about;
  for (const k of ['a', 'b', 'c', 'd'])
    it(`flag ${k}: no unexplained cases`, () => {
      const left = flags.filter((f) => f.flags.some((x) => x.startsWith(k + ':'))).map((f) => f.word);
      expect(left).toEqual([]);
    });
  it('every whitelist entry gives a reason', () => {
    for (const [w, v] of Object.entries(wl)) {
      expect(v.reason.length, w).toBeGreaterThan(20);
      expect(v.flags.length, w).toBeGreaterThan(0);
    }
  });
});

describe('second check round (P2.3 gate re-run): rules found by checking ranks 3,001-10,000', () => {
  it('an older word of the same language written without its language name is a step (supplement < supplere)', async () => {
    expect(forms((await chain('supplement')).hops)).toContain('supplere');
    expect(forms((await chain('wheat')).hops)).toContain('*hwītaz');
  });
  it('an entry with no templates ("Borrowed from Latin interim") still gets its step', async () => {
    expect(codes((await chain('interim')).hops)).toEqual(['la']);
  });
  it('inflections keep their own base word, not the irregular form it looks like (bits, roses, bored)', async () => {
    expect(forms((await chain('bits')).hops)).not.toMatch(/bītan|biten/);
    expect(forms((await chain('roses')).hops)).toContain('rosa');
    expect(forms((await chain('bored')).hops)).not.toMatch(/beran|beren/);
  });
  it('a verb form shows the verb\'s history (liked: līcian, not ġelīċ)', async () => {
    expect(forms((await chain('liked')).hops)).toContain('līcian');
  });
  it('a country beats a rare lowercase homograph (Sudan, not the Korean punch)', async () => {
    expect(codes((await chain('sudan')).hops)).not.toContain('ko');
  });
  it('short abbreviations say what they stand for instead of picking one expansion (mt)', async () => {
    const c = await chain('mt');
    expect(c.note ?? '').toMatch(/^Short for .*mount/i);
  });
  // Phase 3 item 8: personal names and surnames get no journey (harrison, molly) and are left out of the shares
  it('personal names and surnames have no journey: harrison, molly, john; months and places keep theirs', async () => {
    for (const w of ['harrison', 'john', 'david', 'sam', 'kirby']) expect((await chain(w)).nameLike, w).toBe('name');
    for (const w of ['tv', 'uk', 'lol', 'omg', 'brb']) expect((await chain(w)).nameLike, w).toBe('abbr');
    expect((await chain('omg')).note).toMatch(/oh my god/);
    for (const w of ['june', 'july', 'monday', 'london', 'york', 'africa']) expect((await chain(w)).hops?.length, w).toBeGreaterThan(0);
    expect(forms((await chain('york')).hops)).toMatch(/Eoforwīċ/);
    // Phase 3 item 8: personal names get no journey and are left out of the shares
    expect((await chain('molly')).nameLike).toBe('name');
  });
  it('a given name beats a rare look-alike (alan is not alaunt, maria is not the plural of mare)', async () => {
    expect(forms((await chain('alan')).hops)).not.toMatch(/alan[sz]|alán/);
    expect(codes((await chain('maria')).hops)).toContain('la');
  });
});

describe('gate, third run: the four words the judge marked wrong', () => {
  it('jeans is the cloth from Genoa, not the name Jean', async () => {
    const c = await chain('jeans');
    expect(c.note ?? '').toMatch(/Genoa/);
    expect(forms(c.hops)).not.toMatch(/Jeanne|Johanna/);
  });
  it('responsibility was formed in English (responsible + -ity), not borrowed from French "origin"', async () => {
    const c = await chain('responsibilities');
    expect(c.hops?.[0]?.form).toBe('responsible');
    expect(forms(c.hops)).not.toMatch(/origin/);
  });
  it('reflect: the Old French form is the one the text writes (reflecter)', async () => {
    expect(forms((await chain('reflects')).hops)).toContain('reflecter');
  });
  it('modification: Latin modificātiō is a Latin step, and modificāre is Latin, not Middle French', async () => {
    const h = (await chain('modifications')).hops ?? [];
    expect(h.find((x) => x.form === 'modificātiō')?.lang).toBe('la');
    expect(h.find((x) => x.form === 'modificāre')?.lang).toBe('la');
  });
});

describe('compounds with a prefix: the chain goes on through the word, not the prefix', () => {
  it('expect < exspectō < spectō < speciō', async () => {
    expect(forms((await chain('expect')).hops)).toContain('exspectō | spectō | speciō');
  });
  it('perform goes on past parfornir to fornir and Frankish *frummjan', async () => {
    const c = await chain('perform');
    expect(forms(c.hops)).toContain('fornir');
    expect(codes(c.hops)).toContain('frk');
  });
  // (round 2, R1: fortis's own history now continues it to Proto-Indo-European)
  it('effort goes through Latin fortis, never the prefix ex', async () => {
    const h = (await chain('effort')).hops ?? [];
    expect(h.some((x) => x.form === 'fortis')).toBe(true);
    expect(h.some((x) => /^ex-?$/.test(x.form))).toBe(false);
  });
  it('"and its source, Latin X" keeps the Latin step (presume < praesūmere < sūmere)', async () => {
    const h = (await chain('presume')).hops ?? [];
    expect(h.find((x) => x.form === 'sūmere')?.lang).toBe('la');
    expect(forms(h)).toContain('praesūmere');
  });
});

describe('Phase 3 build 3: the planner\'s spot-check leftovers, fixed by rule', () => {
  // (Milestone 1: the entry's text names only Anglo-Norman croiz; crois and crux stood in the tree diagram alone)
  it('across ends at Anglo-Norman croiz, the last step its text names', async () => {
    const h = (await chain('across')).hops ?? [];
    expect(h[h.length - 1]?.form).toBe('croiz');
    expect(forms(h)).not.toMatch(/crux/);
  });
  it('bananas names Wolof banaana, as uncertain ("possible ancestor")', async () => {
    const h = (await chain('bananas')).hops ?? [];
    const wo = h.find((x) => x.lang === 'wo');
    expect(wo?.form).toBe('banaana');
    expect(wo?.uncertain).toBe(true);
  });
  it('could goes on along can\'s line (Old English cunnan) to Proto-Indo-European, whole form', async () => {
    const h = (await chain('could')).hops ?? [];
    expect(h.find((x) => x.lang === 'ine-pro')?.form).toBe('*ǵneh₃-');
  });
  it('she shows the probable Old English hēo, uncertain', async () => {
    const h = (await chain('she')).hops ?? [];
    const oe = h.find((x) => x.lang === 'ang');
    expect(oe?.form).toBe('hēo');
    expect(oe?.uncertain).toBe(true);
  });
  // (Milestone 1: bufan is named in the text; the Proto-Germanic step beyond it was another word's)
  it('above goes on from ābufan to its part bufan and stops there', async () => {
    const h = (await chain('above')).hops ?? [];
    expect(h[h.length - 1]?.form).toBe('bufan');
    expect(codes(h)).not.toContain('gem-pro');
  });
  it('no filler word or first part read as a step (cant, entertain), no word it displaced (badger, not brocc)', async () => {
    for (const w of ['cant', 'entertain', 'badger']) {
      const h = (await chain(w)).hops ?? [];
      expect(h.some((x) => /^(?:or|origin)$/.test(x.form) || x.form === 'inter' || x.form === 'brocc')).toBe(false);
    }
  });
});

describe('Phase 2 review fix 3: the top-3,000 contractions resolve through the app’s own resolver', () => {
  it('each splits into words with a chain, none missing', async () => {
    const { resolveSentence } = await import('../src/data/resolve');
    const ws = "it's i'm that's can't i've he's there's i'll we're i'd won't she's you'll what's aren't we've here's we'll who's you'd they've they'll women's people's weren't world's it'll he'd he'll today's".split(' ');
    const bad: string[] = [];
    for (const w of ws) for (const v of [w, w.replace("'", '’')]) {
      const { words } = await resolveSentence(v, loader);
      if (!words.length || words.some((x) => x.status !== 'ok')) bad.push(v);
    }
    expect(bad).toEqual([]);
    const { words } = await resolveSentence("won't", loader);
    expect(words.map((x) => x.base)).toEqual(['will', 'not']);
  }, 120000);
});

// Milestone 1 ("never confidently wrong"): a step added by continuation stays only when the word's own entry
// text names it, or the entry points to the word the history continues through. These pin the named words.
describe('Milestone 1: no step the entry text does not state', () => {
  const last = (h: Hop[]) => h[h.length - 1];
  it('never keeps its own Old English line (nǣfre), not ever\'s or ne\'s', async () => {
    const h = (await chain('never')).hops ?? [];
    expect(last(h)?.form).toBe('nǣfre');
  });
  it('down ends at Old English dūn; de is French de only; hey ends at Old English', async () => {
    expect(last((await chain('down')).hops ?? [])?.form).toBe('dūn');
    expect(forms((await chain('de')).hops)).toBe('de');
    expect(last((await chain('hey')).hops ?? [])?.lang).toBe('ang');
  });
  it('complete, popular, access, involved come by way of French from Latin, never a Germanic colour', async () => {
    for (const w of ['complete', 'popular', 'access', 'involved']) {
      const c = await chain(w);
      expect(codes(c.hops), w).toContain('la');
      expect(originFamily(c.hops ?? []).family, w).toBe('italic');
    }
  });
  it('group and groups stop at Italian gruppo (the reconstructed *cruppus is not in the text)', async () => {
    for (const w of ['group', 'groups']) expect(last((await chain(w)).hops ?? [])?.form, w).toBe('gruppo');
  });
  it('perfect ends at Latin facere, not a further copied step', async () => {
    expect(last((await chain('perfect')).hops ?? [])?.form).toBe('facere');
  });
  it('rock (stone) stops at Old English, without its sister meaning\'s line', async () => {
    const h = (await chain('rock')).hops ?? [];
    expect(last(h)?.lang).toBe('ang');
  });
  it('control and role go to the Latin roll (rotulus/rota), never the verb rollāre', async () => {
    for (const w of ['control', 'role', 'roll']) expect(forms((await chain(w)).hops), w).not.toMatch(/rollāre/);
    expect(forms((await chain('role')).hops)).toMatch(/rotulus/);
  });
  it('research stops at Old French recerchier; check at eschequier; tour at Old French tour', async () => {
    expect(last((await chain('research')).hops ?? [])?.form).toBe('recerchier');
    expect(last((await chain('check')).hops ?? [])?.form).toBe('eschequier');
    expect(last((await chain('tour')).hops ?? [])?.lang).toBe('fro');
  });
  it('score ends at Proto-Germanic *skurō; letter at Latin littera (no Etruscan or Greek)', async () => {
    expect(last((await chain('score')).hops ?? [])?.form).toBe('*skurō');
    const l = (await chain('letter')).hops ?? [];
    expect(last(l)?.form).toBe('littera');
    expect(codes(l).some((c) => ['ett', 'grc'].includes(c))).toBe(false);
  });
  it('risk keeps its "perhaps" step as uncertain', async () => {
    const h = (await chain('risk')).hops ?? [];
    expect(last(h)?.uncertain).toBe(true);
  });
  it('please is first "if you please"; perhaps has no parchaunce step', async () => {
    expect((await chain('please')).hops?.[0].form).toBe('if you please');
    expect(forms((await chain('perhaps')).hops)).not.toMatch(/parchaunce|par /);
  });
  it('march alone is the walking word; co is a note, not company\'s Latin journey', async () => {
    expect(forms((await chain('march')).hops)).toMatch(/marcher/);
    const co = await chain('co');
    expect(co.hops).toBeNull();
    expect(co.note ?? '').toMatch(/company/);
  });
  it('wholly does not take the plant holly\'s history; quite keeps the line its entry points to', async () => {
    expect(codes((await chain('wholly')).hops)).toEqual(['enm']);
    expect(forms((await chain('quite')).hops)).toMatch(/quietus/);
  });
});
