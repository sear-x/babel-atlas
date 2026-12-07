// Phase 3 round-1 fixes: merges the chain drafts (data/p3/fix/out-*.json, Sonnet helpers following
// scripts/p3/FIX-CHAINS.md against the entry texts) into data/fixes-p3.json, with the build session's review
// applied (RENAME, DROP, APPEND below). The build reads data/fixes-p3.json: a chain or note replaces the word's
// override; "keep" entries record a judge's complaint that was checked and rejected, with the reason.
//   node scripts/p3/apply-fixes.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// the pack was keyed by the base word the app looked up; the fix belongs to the inflected word itself
const RENAME = { that: 'those', this: 'these', go: 'gonna' };
// reviewed and not applied (reason)
const DROP = {
  // Phase 3 review round 1, A5: a past tense follows its verb (ate through eat, blew through blow), never a
  // stub of its own: the round-1 drafts gave these their own short or doubtful lines
  ate: 'past tense of eat: shown through eat (review A5)',
  blew: 'past tense of blow: shown through blow (review A5)',
  taught: 'past tense of teach: shown through teach (review A5)',
  chopped: 'chopped is shown through chop, as every regular inflection is; a separate -ed step adds nothing',
  john: 'a personal name: shown as a name note (data/names-hand.json), never a journey',
  george: 'a personal name: shown as a name note (data/names-hand.json), never a journey',
  lock: 'the entry gives the verb and the noun one etymology (lock 1: Middle English lok < Old English loc); the drafted lūcan line is not in the text',
  harbour: 'a meaning problem: the surname note came from the capitalised spelling; fixed in data/names-hand.json (not a name)',
  tech: 'Phase 2 rule kept: a clipping keeps the part it kept (techno-), which leads on to Greek τέχνη, as technology, technician and technique do',
  flour: 'a meaning problem: fixed in data/senses-hand.json (flour is a spelling of flower: looked up as flower)',
};
// the build session's corrections to a draft (reason in the why)
const EDIT = {
  phone: { chain: [['en', 'telephone', 'root', 'clipping of telephone'], ['fr', 'téléphone', 'bor'], ['grc', 'φωνή', 'bor', 'sound', null, 'phōnḗ', 'with τῆλε (têle, “far”)'], ['grk-pro', '*pʰōnā́', 'inh'], ['ine-pro', '*bʰeh₂-', 'inh']], why: 'clipping of telephone, French téléphone, built from Greek τῆλε + φωνή; the head φωνή (sound) carries the line (no separate -phone step: not in the text)' },
  brazil: { patch: (c) => c.map((h) => (h[0] === 'gem-pro' ? [h[0], h[1], 'bor~?', ...h.slice(3)] : h)), why: 'Portuguese brasa, perhaps ultimately from Proto-Germanic *brasō: the jump is marked ultimately and uncertain' },
};
// a chain that ends in an English word continues with that word's own history (as built)
const APPEND = { past: 'pass' };
// round 2: the meaning a fix belongs to, where matching by shared forms picked another (1 = the first meaning):
// stuff and even were drafted from etymology 1 / the adverb entry, which are their first meanings
const SENSE = { stuff: 1, even: 1 };

const out = {};
for (const f of readdirSync('data/p3/fix').filter((x) => /^out-\d+\.json$/.test(x)).sort()) {
  for (const [k0, v] of Object.entries(JSON.parse(readFileSync(`data/p3/fix/${f}`, 'utf8')))) {
    const k = RENAME[k0] || k0;
    if (DROP[k]) { out[k] = { keep: true, why: 'build session: ' + DROP[k] }; continue; }
    if (v.sense) { out[k] = { keep: true, why: `meaning, not chain (${v.sense}); handled in data/senses-hand.json or the context rules` }; continue; }
    if (EDIT[k]) { const e = EDIT[k]; out[k] = { ...v, chain: e.chain ?? e.patch(v.chain), why: 'build session: ' + e.why }; continue; }
    out[k] = { ...v, ...(SENSE[k] ? { sense: SENSE[k] } : {}), ...(APPEND[k] ? { append: APPEND[k] } : {}), ...(RENAME[k0] ? { why: `${v.why} (drafted under ${k0})` } : {}) };
  }
}
// round 3 (judges of the top 1,000): hand entries by the build session, each against the entry text
const EXTRA = {
  been: { chain: [['enm', 'been', 'inh', 'past participle'], ['ang', 'ġebēon', 'inh']], why: 'round 3: the past participle line of the been entry stops at Old English (ġe)bēon; the older steps came from be and are not in this text (the entry goes no further)' },
  al: { note: 'A short form of names such as Albert or Alan; also an old spelling of all.', kind: 'note', why: 'round 3: alone, al is the short name Al or old "all" (etymology 2); the Hindi mulberry word drawn before is a rare specialist entry' },
  non: { note: 'From the prefix non- (“not”).', kind: 'note', why: 'round 3: the text says only "From non- (prefix)"; the Latin nōn step drawn before is not in it' },
};
for (const [k, v] of Object.entries(EXTRA)) out[k] = v;
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync('data/fixes-p3.json', JSON.stringify({ _about: 'Phase 3 round-1 fixes from the judges of the top 1,000 and the development sentences: word -> {chain|note+kind|keep, why}. Drafted by Sonnet helpers against the entry text (scripts/p3/FIX-CHAINS.md), reviewed by the build session (scripts/p3/apply-fixes.mjs). A chain or note replaces the word\'s hand override; keep = the complaint was checked and rejected.', ...sorted }, null, 0).replace(/\},"/g, '},\n"') + '\n');
const n = (p) => Object.values(sorted).filter(p).length;
console.log(`data/fixes-p3.json: ${n((v) => v.chain)} chains, ${n((v) => v.note)} notes, ${n((v) => v.keep)} kept`);
