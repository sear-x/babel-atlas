# Instructions for the sense judges (Phase 3, P3.2 items 1, 2 and 8)

You decide, for each English word in your batch file, which of its Wiktionary etymologies the app should show.
The app (Babel Atlas) takes a sentence a visitor types and draws each word's history on a map. A wrong
etymology (the tin "can" for the modal verb "can", the unit of area "are" for the verb "are") is the
worst mistake it can make. Work only from the batch text and your knowledge of everyday English usage.

## Batch format

Each word starts with `### word (rank N)` (rank = frequency rank in English; 1 = commonest) and what the
app currently shows. Then one block per etymology:

- `G spelling:key [parts of speech with sense counts; flags]` (multi-origin batches, `m-NN`), or
- `OWN spelling:key [...]` = the form's own etymologies, and `BASE base spelling:key [...]` = the base
  word's etymologies (inflection batches, `i-NN`: words like left, rose, drank, lives, found, is, has).
- `CAP Spelling:key` = a capitalised spelling (a name or a month: March, May, Bill).
- flags: `form` = every sense is "plural/past/... of X"; `alt` = every sense is "alternative spelling of X";
  `abbr` = only abbreviations; `name` = only proper-name senses.

## What to output

One JSON object per line, one line per word, in the same order, written to the decisions file you are told.

```
{"w":"can","senses":[{"g":"can:n1","pos":"modal","label":"be able to"},{"g":"can:n2","pos":"noun","label":"a metal container"}],"why":"modal verb is by far the everyday use; the container is also everyday"}
{"w":"left","senses":[{"via":"leave","pos":"verb","label":"past tense of leave"},{"g":"left:n1","pos":"adj","label":"the side, opposite of right"}],"why":"..."}
{"w":"drank","senses":[{"via":"drink","pos":"verb","label":"past tense of drink"}],"why":"..."}
{"w":"john","senses":[],"name":true,"why":"typed alone it is the given name"}
{"w":"tv","senses":[],"abbr":"television","why":"initialism"}
```

- `senses`: the meanings a careful English reader could plausibly mean when typing this word in an
  ordinary sentence, **the most common everyday meaning first**. Add a second (or third) only when it is
  genuinely everyday too (rose: flower / past of rise; bank: money / river; mine: pronoun / pit; can:
  modal / container; left: past of leave / direction; fire: the flames (noun) / to dismiss or shoot (verb)
  only if a different etymology). Never add obsolete, archaic, rare, dialect, regional (Singlish etc.),
  slang-only, technical or specialist meanings, or abbreviations. Most words get exactly one sense.
  Two meanings from the SAME etymology key are one sense: list a key once.
- each sense is either
  - `{"g":"spelling:key", ...}`: show that etymology (any key listed for the word: G, OWN or CAP), or
  - `{"via":"base", ...}` (inflection batches): show the base word's history (drank -> drink). Use `via`
    when the form's meaning is just the inflection of the base (has, said, cats, tried). If the form has
    an OWN etymology for that same inflected meaning with its own origin text (left:n2 "past of leave",
    from Old English lǣfed), you may use that `g` instead; prefer `via` when unsure.
- `pos`: the part of speech of that meaning: noun, verb, modal (can, could, may, might, must, shall,
  should, will, would), aux (be, have, do and their forms: is, are, was, were, been, has, had, does,
  did), adj, adv, pron, det, prep, conj, num, intj, particle. For `via` senses, the base's part of speech
  that the form belongs to (drank -> verb; leaves as plural of leaf -> noun).
- `label`: 2-6 plain lower-case words saying which meaning it is, as a visitor would understand it
  ("be able to", "a metal container", "past tense of rise", "the flower", "plural of leaf", "the month").
- `name: true` (with empty senses): the word, typed in a sentence, is chiefly a personal given name or
  surname (john, david, sam, kirby). NOT for place names, months, weekdays, nationalities, languages or
  ordinary words that are also names (bill, rose, may, mark): give those their senses.
- `abbr: "expansion"` (with empty senses): chiefly an initialism or abbreviation (tv, uk, usa, lol, omg,
  brb, dr, etc). Not for clipped words that are ordinary words now (phone, exam, bus, fridge).
- `why`: one short reason.

## Rules

1. Choose by everyday use, never by how many senses the dictionary lists.
2. Function-like words: the pronoun, determiner, modal or auxiliary verb, preposition or conjunction
   etymology wins (mine = pronoun first; can = modal first; might = modal first, "power" second).
3. A capitalised spelling (CAP) never beats a lowercase everyday meaning; add it as a further sense only
   when it is an everyday meaning of the word as typed (march: walk / the month March; may: modal / the
   month May). Months and weekdays typed in lowercase still mean the month.
4. Clippings and shortenings count as real everyday words (fan = enthusiast, a clipping of fanatic; fans
   in a sentence about sport means the enthusiasts).
5. A group flagged `form` (are, is, were, been) counts only if its origin text gives the word its own
   history (are: Old English earun); then it is the right choice for that word.
6. A group with no origin text and no chain can still be the right meaning: choose it anyway; we will
   follow its spelling or base.
7. If no listed key fits the everyday meaning, give your best `via` or key and say so in `why`.
