# Drafting corrected chains (Phase 3, round 1 fixes)

Each `### key` block in your pack is one word whose chain the judges flagged. It shows what the app draws
(SHOWN, newest first, starting below Modern English), the judges' notes (they may disagree, and they can be
wrong), and the dictionary entries of the word, of its base and of English words in its chain.

The ENTRY TEXT is the only standard. Decide for each key:

1. **The judges are right** → write the corrected chain.
2. **The judges are wrong** (the shown chain already follows the text, or the text goes no further) → `keep`, with the reason.
3. **The problem is the meaning, not the chain** (wrong homograph, verb vs noun for the sentence) → `sense`, saying which
   etymology number and part of speech the word/sentence needs. Do not write a chain for it.

## Chain format (exactly like data/overrides.json)

A JSON array of steps, newest first, starting with the step right below Modern English (usually Middle English):
`[code, form, rel, gloss?, year?, tr?, also?]`

- `code`: the language code. Use codes already in the SHOWN chain or in data/languages.json (keys are codes; each has
  a "name"). Common: enm Middle English, ang Old English, gmw-pro Proto-West Germanic, gem-pro Proto-Germanic,
  ine-pro Proto-Indo-European, non Old Norse, fro Old French, frm Middle French, xno Anglo-Norman, fr French, la Latin,
  la-lat Late Latin, la-med Medieval Latin, la-vul Vulgar Latin, itc-pro Proto-Italic, grc Ancient Greek, en English.
- `form`: exactly as written in the text (macrons, leading * for reconstructed forms). One form only.
- `rel`: `inh` (inherited along the same language line), `bor` (borrowed from another language), `cal` (calque, the
  chain stops there), `root` (built in English from that English word, code `en`). Add `?` when the text hedges this
  step (perhaps, possibly, probably, uncertain, "X or Y", disputed); every older step behind it is made uncertain
  automatically. Add `~` when the text says "ultimately from" or plainly skips stages.
- `gloss`: the meaning the text gives in quotes, short; else omit or null.
- `year`, `tr`: null unless the text gives an attestation year for this word / a transliteration for a non-Latin script.
- `also`: a short phrase naming a second source the text gives beside this step, e.g. `"and Old French clos"`,
  `"with on (“in, on”)"` for a compound inside an older language, or `"or *meg-"` for an alternative form. Use
  null placeholders before it, e.g. `["ang", "būtan", "inh", "outside of", null, null, "with on (“in, on”)"]`.

Rules: follow the main line of descent; a compound or prefixed word inside an older language continues through the
part that carries the meaning (the stem; for two nouns the second, head noun) and names the other part in `also`.
Two separate sources ("partly from A, partly from B", "from A and B") → the first named as the line, the second in
`also`. Never include cognates, "compare", "related to", "doublet of", "influenced by". Stop at the first
Proto-Indo-European form or other top proto-language. Keep any SHOWN step that is right.

## Output

Write ONE JSON object with the Write tool to the output file named in your task, keys in pack order:
```
{
  "about": { "chain": [["enm","aboute","inh"],["ang","abūtan","inh"],["ang","būtan","inh","outside of",null,null,"with on (“in, on”)"],["ang","ūtan","inh","outside",null,null,"with be (“by”)"]], "why": "text: abūtan from on + būtan, itself be + ūtan" },
  "oh": { "keep": true, "why": "the text says only 'Inherited from Middle English o' and goes no further" },
  "bank": { "sense": "etymology 1 noun (money) for 'pay in at the bank'", "why": "..." },
  "u": { "note": "Short for you.", "kind": "abbr", "why": "text: abbreviation of you" }
}
```
`why`: one short sentence quoting or citing the text. Do not edit any other file, do not run the build, no network.
