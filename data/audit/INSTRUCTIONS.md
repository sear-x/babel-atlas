# How to judge one word

You are checking an etymology map. For each word the batch file shows:
- **SHOWN**: the chain the app draws, newest first: Modern English ← (each older step). Each step is
  `Language [code] form (“gloss”) — relation`. Relations: *inherited* (same language line, e.g. Old English → Middle English),
  *borrowed* (taken from another language), *modelled on (calque)* (a loan translation; the chain stops there on purpose),
  *built from the English word* (the word is formed in English from that word; that word's own history follows).
  `ULTIMATELY` means the text says "ultimately from" or skips stages; the app draws it as a dotted, elided step.
  `UNCERTAIN` means the app marks the step as uncertain.
  A **NOTE** means the app shows a sentence instead of a chain.
- **ENTRY TEXT**: the word's own Wiktionary etymology. This is the only standard. Do not use your own knowledge of
  etymology to overrule the text, except to decide which meaning of the word is the everyday one (see wrong-word).
- Meanings of the etymology used, and the first meaning of the other etymologies of the same spelling.

Judge strictly against the ENTRY TEXT. Pick exactly one verdict:

| verdict | when |
|---|---|
| `correct` | Every shown step is stated in the text, in that order, for the word's main line of descent, and the chain does not stop early while the text plainly continues the same line. Relation mistakes that do not change the story (inherited vs. derived inside one language line) are still correct. A chain may legitimately stop at a calque, at "of uncertain/unknown origin", or at the first Proto-Indo-European / top proto-language. Steps the text gives only as cognates, "compare", "related to", "doublet of", "influenced by" must NOT be in the chain. |
| `uncertain-ok` | The text hedges ("perhaps", "possibly", "probably", "uncertain", "either ... or") and the app marks it (UNCERTAIN, ULTIMATELY, or a NOTE saying the origin is uncertain/unknown), or the app shows only the part before the hedge. |
| `note-ok` | A NOTE is shown, it matches what the text says, and the text gives no ancestor chain the app should have drawn (e.g. "Clipping of photograph.", "Blend of X and Y.", "Coined by …", "Unknown."). |
| `incomplete` | Right as far as it goes, but leaves out steps the text plainly states for the same line (e.g. stops at Old French when the text continues "from Latin X, from Proto-Italic Y"), or shows a NOTE where the text gives a clear chain. |
| `wrong-step` | A shown step is not in the text, is a cognate/compare/influence/alternative, is in the wrong order, is the wrong language, or the relation is badly wrong (e.g. "borrowed" where the text says inherited from the ancestor of English, or a Latin word shown as the source when the text says it was only a model). |
| `wrong-word` | The history shown belongs to a different word or a different meaning than the everyday meaning of the word (a homograph: e.g. "mum" shown with the history of mum = silent instead of mum = mother; "date" the fruit for date the day), or "Looked up as" names a different word than the one it should be. |
| `missing` | NOTHING SHOWN although the text gives an origin. |

Write one JSON object per line (JSON Lines) to the output file named in your task, one line per word, in batch order:

```
{"n": 12, "word": "summer", "verdict": "correct", "problem": "", "fix": null}
{"n": 13, "word": "fee", "verdict": "wrong-step", "problem": "Old French fieu is only a contamination; chain should go Old English feoh -> Proto-Germanic *fehu -> PIE *péḱu", "fix": [["enm","fee","inh"],["ang","feoh","inh"],["gem-pro","*fehu","inh"],["ine-pro","*péḱu","inh"]]}
```

- `problem`: one short sentence, empty for correct / uncertain-ok / note-ok.
- `fix`: for `incomplete`, `wrong-step`, `missing`: the chain the text supports, newest first, as
  `[code, form, rel, gloss?]` with `rel` one of `inh`, `bor`, `cal`, `root` plus optional suffix `~` (ultimately / skipped stages)
  and/or `?` (uncertain), e.g. `"bor?"`, `"inh~"`. Use the language codes shown in the batch where possible; otherwise look the
  name up in `data/languages.json` (keys are codes; each has a "name" and sometimes "aliases"); if a language is not
  there, write its name instead of a code. Forms exactly as written in the text (keep macrons, leading * for reconstructed forms).
  Stop at the first Proto-Indo-European form or other top proto-language. For `wrong-word`, `fix` may be a chain (if the
  right etymology is visible among the text you were given) or a short string saying which meaning/etymology should be used.
  When the right answer is a note, `fix` may be `{"note": "...", "kind": "note"|"unknown"|"imitative"}`.
- Be strict but fair: the gate counts only `correct`, `uncertain-ok`, `note-ok` as right.
- Do not edit any project file other than your output file. Do not run the build. Do not use the network.
