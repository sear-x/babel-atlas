# Hand-check of the top 3,000 words (PLAN.md P2.3 item 4)

Checked on 2026-12-04 against each word's own Wiktionary etymology text (the `etymology_text` field of the
kaikki.org English extract, 2026-10-01 dump). Nothing was checked against other dictionaries.

## How

- `node scripts/audit-batches.mjs top3000 12` wrote the 3,000 most frequent words into 12 batches: for each
  word, the chain the app draws, the meanings of the etymology used, the first meaning of the other
  etymologies of the same spelling, and the entry text. 678 words that the app looks up through another word
  (children → child, went → go) were checked as a list of mappings instead; the remaining 2,322 words were
  judged one by one.
- 12 helpers (Claude Sonnet, one per batch) judged every word with the rules in `data/audit/INSTRUCTIONS.md`:
  correct, uncertain-ok, note-ok (these three count as right), incomplete, wrong-step, wrong-word, missing.
  Their verdicts are in `data/audit/top3000-verdicts.jsonl` and `data/audit/top3000-mapped-verdicts.jsonl`.
- 45 of the 2,322 were contractions (it's, don't). The app splits these into two words before looking them
  up, so they are never shown as one word; they are left out of the counts below.

## First pass (before fixing), 2,277 words

| verdict | words | share |
|---|---:|---:|
| correct | 1,759 | 77.3% |
| uncertain-ok (the text hedges and the app marks it) | 140 | 6.1% |
| note-ok (a stated origin shown as a sentence) | 90 | 4.0% |
| **right in total** | **1,989** | **87.4%** |
| incomplete (stops early or skips a stated step) | 167 | 7.3% |
| wrong-step (a step not in the text, or a cognate/alternative shown as a step) | 55 | 2.4% |
| wrong-word (another word's or another meaning's history) | 66 | 2.9% |
| missing | 0 | 0% |

Mappings: 6 of 678 were wrong (these → thi, as → a, non → none, founded → find, mm → m; left → leave was a
judgement call and is kept).

## Fixes

By rule, in `scripts/lib/chain.mjs` and `scripts/build-data.mjs` (each repeats across many words, also beyond
the top 3,000):
1. Entries that open with a "PIE word" box were read as if the box were the start of the text, which cut the
   chain after Middle English (name, four, five, seven …). The box is now skipped.
2. A bare list of languages ("Anglo-Norman X, Middle French Y, and Old French Z, from Latin …") was treated as
   a second, parallel source, which stopped the chain (public, general, music). Now only "and from" /
   "or from" starts a second source; after one, its own steps are skipped until the text joins the lines
   again ("both from", "all ultimately from").
3. Words named after "influenced by", "compare", "contamination from" no longer pull their own history in.
4. Capitalised spellings: a name (the surname Than, the village Shit, the town Sale) no longer replaces an
   everyday lowercase word; it wins only when it clearly outweighs it (German, Greek, English, Canada).
5. A word with an everyday meaning of its own is no longer treated as a form of a rarer word through its
   capitalised spelling (this ≠ plural of the surname Thi; us ≠ u; gas ≠ ga; thus ≠ thou); a form of a much
   commoner word wins over a thin entry of its own (harder = comparative of hard, not the fish "haarder").
6. Two words pointing at each other (trainer ↔ trainers) no longer leave both unresolved.
7. Words built on a hand-corrected word (tricky ← trick) use the corrected chain.

By hand, in `data/overrides.json`: the helpers proposed a corrected chain for most problems (newest first,
from the entry text); these were applied after a clean-up (one step per language, nothing after
Proto-Indo-European, language codes checked), and about 45 more were written by hand (mostly wrong-word cases:
own, stick, warm, swear, pool, scare, Joseph, abbreviations such as Mr, Dr, Ms, PC as notes). 58 older
overrides from phase 1 that contradicted the entry text, or that the new rules now match, were removed
(whisky, street, sugar and others). The list now has 345 entries.

Not re-judged one by one after fixing: the fixed words were checked only by the rule tests and by eye for a
sample; the independent check is the fresh sample below.

## Acceptance gate (P2.3 item 5)

See the Phase 2 section of `REPORT.md` and `data/gate-*.json(l)` for the fresh samples drawn after fixing
stopped and the verdicts of a separate helper.

## Second round (ranks 3,001–10,000, mappings, overrides) and gate re-run

`node scripts/audit-batches.mjs range 3001 10000 200 mid` (22 batches, 4,390 words) and
`node scripts/audit-batches.mjs overrides` (313 hand-corrected words) were judged by 13 Sonnet helpers with the
same rules; one more helper checked the 2,539 word-to-base mappings. Verdicts: `data/audit/round2/`.
Fixes (12 rules, about 520 corrections) and the second gate run (not met) are described in the Phase 2 section at
the top of `REPORT.md`; the second-run samples and verdicts are `data/gate2-*`.
