# Judging words (Phase 3 check: top 1,000 words and development sentences)

You check an etymology map. The app takes a sentence, finds every word's history and draws it as a journey
across a map, coloured by language family. Your batch file shows, for each word:

- **SHOWN**: exactly what a visitor sees for the word.
  - `family "…"`: the colour family. The rule: the family of the **oldest real ancestor reached by inheritance,
    borrowing or derivation**, where Proto-Indo-European does not count as a family (a chain that reaches PIE
    through Latin is "Latin & Romance", through Old English "Germanic", through Greek "Greek"). A word with no known
    origin is "Unknown"; a word formed in English (clipping, blend, abbreviation, compound) counts as "Germanic".
  - `looked up as "X"`: the app shows the history of X (an inflection shown through its base, e.g. *went* → *go*).
  - `compound part k/n of W`: the app splits the compound W into its parts and draws each part's journey.
  - `meaning shown`: when a spelling has several unrelated origins, the meaning the app chose; `other meanings
    offered in the card` are one tap away for the visitor.
  - The chain, newest first: `Modern English ← step ← older step …`. Each step: language, form, [transliteration],
    (“gloss”), relation (inherited / borrowed / modelled on (calque) / built from the English word). Marks:
    `ULTIMATELY` = the entry skips stages ("ultimately from"), drawn dotted; `UNCERTAIN` = drawn faint with a "?".
    A step may say ", and Old French X" when the entry names a second source.
  - `NOTE (…)`: a sentence shown instead of a journey ("Of unknown origin.", "Short for television.",
    "A personal name; …").
- **ENTRY "…"**: the word's dictionary entries (from Wiktionary): every etymology of the spelling, with its parts of
  speech, first meanings and etymology text; also the entries of the base it is looked up as, of compound parts
  and of the capitalised spelling.

The ENTRY TEXT is the standard for the chain. Use your own knowledge only to decide which meaning is the everyday
one (for a word alone) or the one meant in the sentence (for sentence batches).

## Verdicts (pick exactly one per word)

| verdict | when |
|---|---|
| `RIGHT` | The meaning is the everyday one (word alone) or the one meant in the sentence; every shown step is stated in the text for that meaning's line, in that order; family follows the rule; nothing hedged is drawn as certain. Relation slips inside one language line (inherited vs derived) do not matter. A chain may stop at a calque, at "of uncertain/unknown origin", or at the first PIE/top proto-language. |
| `UNCERTAIN-OK` | The text hedges (perhaps, possibly, probably, uncertain, either … or, disputed) and the app marks that step or an earlier one UNCERTAIN, or stops before the hedge, or shows a note saying the origin is uncertain. |
| `NOTE-OK` | A note is shown and matches the text, and the text gives no ancestor chain that should have been drawn (clipping, blend, coined, unknown, abbreviation, personal name). |
| `INCOMPLETE-ENDS` | The chain stops early but the entry text itself goes no further for this line (e.g. the text says only "From Middle English X" and gives no older form). Allowed; say where it ends. |
| `INCOMPLETE` | Right as far as it goes, but leaves out steps the text plainly states for the same line, or shows a note where the text gives a clear chain. |
| `WRONG-SENSE` | The history drawn belongs to a different meaning/homograph than the everyday one (word alone) or the one meant in the sentence (sentence batches) — e.g. *bank* the riverside drawn for "I went to the bank to pay in a cheque". If the right meaning is among the `other meanings offered`, still say WRONG-SENSE (the visitor sees the wrong one first) but name the right one. Also `looked up as` a wrong base. |
| `WRONG-CHAIN` | A shown step is not in the text for that line, is only a cognate/compare/doublet/influence, is in the wrong order or wrong language, or a relation is badly wrong (borrowed vs inherited from an ancestor of English). |
| `WRONG-FAMILY` | The chain is right but the family label breaks the rule above. |
| `OVERCONFIDENT` | The text hedges a step that the app draws as certain (no UNCERTAIN on it or on any newer step, no "probably" note). |
| `NAME-JOURNEY` | A personal name or abbreviation is given a journey where it should be a note, or an ordinary word is wrongly shown as a name/abbreviation note. |
| `MISSING` | Nothing shown although the text gives an origin. |
| `NOT-A-WORD-ISSUE` | Sentence batches only: the token is a number, symbol or something the app rightly does not look up. |
| `UNSURE` | You cannot decide from what is given; say why. Use rarely. |

Be strict but fair. Compound parts: judge each part's own journey; also say WRONG-CHAIN if the split itself is wrong
(e.g. a word that is not a compound in the text). For sentence batches judge each word **in its sentence**: a
function word, a pronoun or an inflection is judged like any other word.

## Output

JSON Lines, one object per judged item, in batch order, to the output file named in your task (and nothing else).

Top-1,000 batches (`t-NN.md`), one line per word:
```
{"rank": 12, "word": "fee", "verdict": "WRONG-CHAIN", "problem": "Old French fieu is only an influence; the text's line is Old English feoh < Proto-Germanic *fehu", "fix": "ang:feoh < gem-pro:*fehu < ine-pro:*péḱu"}
```
Sentence batches (`s-NN.md`), one line per shown word (a compound gives one line per part; use the text in brackets):
```
{"id": "s014", "word": "bank", "verdict": "WRONG-SENSE", "problem": "the sentence means the money institution; the riverside sense is shown", "fix": "etymology 1"}
```
`problem` is one short sentence, empty for RIGHT / UNCERTAIN-OK / NOTE-OK / NOT-A-WORD-ISSUE. `fix` is a short
string (the right chain or meaning), or null. Do not edit any other file, do not run the build, do not use the network.
