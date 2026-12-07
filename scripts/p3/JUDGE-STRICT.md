# Strict reading (planner's review round 1, item A8)

Read scripts/p3/JUDGE-WORDS.md first: the verdicts and the output format are the same. This round is stricter in
three ways. Apply them to every word.

1. **A chain that stops while the entry goes on fails.** If the shown chain ends at a step and the ENTRY TEXT for
   that line names an older form after it ("from Old French X, from Latin Y" and the chain stops at Old French X),
   the verdict is `INCOMPLETE`, never `INCOMPLETE-ENDS`. This includes text in a later sentence of the same entry
   that plainly continues the same line ("This is usually taken to be an alteration of earlier sprecan, from
   Proto-West Germanic *sprekan").
2. **A chain that stops while its base word goes on fails.** If the word is built on an English base word (the
   entry says "from X + -ness", "Morphologically X + -ly", "equivalent to X + -er", or it is looked up as X) and the
   chain stops at a Middle or Old English step while the base word's own entry (shown in the batch) goes further
   back, the verdict is `INCOMPLETE`. Name the base and where its history goes.
3. `INCOMPLETE-ENDS` is only for a chain whose entry text, AND the entry of any base word it is built on, really go
   no further for that line. Say in `problem` where it ends and that neither text goes on.

## The line on "incomplete" (planner's review round 2, R5: the judges and the planner use this same line)

Counted WRONG (verdict `INCOMPLETE`):
- a chain that ends at Middle or Old English, Old or Middle French, Anglo-Norman, or any modern language, while
  the entry text, a base word, or another chain in the data goes on;
- a chain that drops a part of a formed word (today = to + day, women = wife + men, never = ne + ever: every part
  is drawn, or the affix is named);
- a chain that ends before a form the chosen etymology text names with "from";
- any stop that changes the family colour (the oldest step shown sets the colour: a stop at Old French when the
  text goes on to Latin and Greek gives the wrong family).

Listed, NOT wrong (verdict `INCOMPLETE-ENDS`):
- the text and the data go no further;
- or the only thing missing is word-formation INSIDE an ancient language that the text mentions in passing
  (Latin sēcūrus = sē- + cūra; minister = minor + -ter; Moneta the temple), provided the chain already reaches
  that ancient word.

A step the text gives as uncertain ("probably", "usually taken to be", "perhaps") must be shown as uncertain; drawn
as certain it is `OVERCONFIDENT`.

Also strict:
- A calque (a word modelled on a foreign word, "calque of …", "modelled on …") is not an ancestor: if a calque's
  model is drawn as the word's origin, or sets the colour family, that is `WRONG-CHAIN` (or `WRONG-FAMILY`).
- A form of a word (past tense, plural, participle) shown with a history of a different word is `WRONG-SENSE`.
- A personal given name or surname gets a note, never a journey (`NAME-JOURNEY` if it has one); this applies to
  every name alike.
- For the word alone, the everyday meaning is the one most frequent in running English text (rose: the past tense
  of rise; close: shut).

Write only the output file named in your task.
