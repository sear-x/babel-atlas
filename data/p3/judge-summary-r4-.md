# Phase 3 judge summary (r4-)

## Top 1,000 (two independent Sonnet judges, A and B)
- right by both: 997 of 1000; not right by at least one: 3; judges agree on right/not right: 999
- missing verdicts: A 0, B 0
- verdicts A: {"RIGHT":860,"INCOMPLETE-ENDS":14,"UNCERTAIN-OK":108,"NOTE-OK":16,"NAME-JOURNEY":1,"INCOMPLETE":1}
- verdicts B: {"RIGHT":864,"UNCERTAIN-OK":103,"INCOMPLETE-ENDS":15,"NOTE-OK":15,"INCOMPLETE":3}

### Not right (A | B)
- 401 **john**: A NAME-JOURNEY (The everyday word (toilet, client) is an ordinary common noun derived from the given name, but it is shown as a bare personal-name note with no chain.) | B INCOMPLETE (Everyday sense (toilet) is stated as derived from the given name John, whose entry gives a full chain; only a name note is shown.)
- 471 **check**: A INCOMPLETE (The verb line says 'partly from Old French eschequier and partly from the noun', but the noun line (Old French eschec < Medieval Latin scaccus < Arabic šāh < Persian) is left out.) | B INCOMPLETE (Text says chekken is partly from Old French eschequier and partly from the noun; the noun's chain (Old French eschec < Medieval Latin scaccus < Arabic < Persian) is left out.)
- 498 **non**: A NOTE-OK | B INCOMPLETE (Only 'from the prefix non-' is shown, but the entry tree gives Old English nān- > Middle English non- > English non- and nān < Proto-West Germanic *nain < Proto-Germanic *nainaz.)

### Allowed: the entry itself goes no further (INCOMPLETE-ENDS)
as, an, too, those, look, government, national, kind, oh, international, quite, london, across, de, department, british, stage, release, lose, okay, released, tonight

## Development sentences (one Sonnet judge, every word looked up in the entry)
- sentences judged: 220 of 220; fully right: 205 (93.2%)
- word verdicts: {"RIGHT":1667,"INCOMPLETE":7,"UNCERTAIN-OK":148,"WRONG-SENSE":7,"WRONG-CHAIN":1,"UNSURE":1,"INCOMPLETE-ENDS":16,"WRONG-FAMILY":1,"NOTE-OK":32}

### Sentences with a wrong word
- s028 "The old man walked slowly along the beach with his dog.": **walked** INCOMPLETE (the text gives Old English wealcan / wealcian before Proto-West Germanic *walkan; the chain jumps from Middle English walk straight to the proto-language)
- s048 "Voters head to the polls on Thursday in a closely watched election.": **closely** WRONG-SENSE (the adjective/adverb close (near, careful) is from French clos < Latin clausum; the verb close (Old English clysan) is drawn)
- s053 "Court rules in favour of tenants in landmark housing case": **rules** WRONG-SENSE (the sentence uses the verb (a court rules); the noun chain (regula) is shown and the card calls it 'plural of rule')
- s054 "Oil prices rise as talks between producers collapse": **talks** WRONG-SENSE (the sentence means the noun (negotiations); the verb 'to speak' is shown)
- s060 "A new study links sleep loss to heart disease.": **study** WRONG-SENSE ('a new study' is the noun (Old French estudie < Latin studium); the verb chain is shown first); **sleep** WRONG-SENSE ('sleep loss' is the noun (OE slaep < PWG *slap < PGmc *slepaz); the verb is shown)
- s066 "Talks stalled on Wednesday after both sides rejected the offer.": **Talks** WRONG-SENSE (the sentence means the noun (negotiations); the verb 'to speak' is shown)
- s069 "The tech giant unveiled its latest smartphone in California.": **tech** WRONG-CHAIN (the text says only 'clipping of technology, technician, technique'; the chain skips technology's own step (borrowed from Greek technologia) and invents a 'techno-' step with a made-up gloss); **unveiled** INCOMPLETE (veil stops at Middle English; the text gives Anglo-Norman/Old Northern French veil < Latin velum, so the family should be Latin & Romance)
- s070 "Workers walked out after management refused to negotiate.": **walked** INCOMPLETE (the text gives Old English wealcan / wealcian before Proto-West Germanic *walkan; the chain jumps from Middle English walk straight to the proto-language)
- s075 "Cyclists will be banned from the old town centre from March.": **Cyclists** WRONG-SENSE (a cyclist rides a bicycle; that cycle is etymology 2 (from -cycle in bicycle), not the circle/period sense drawn)
- s078 "Bridge collapse leaves dozens missing, authorities say": **dozens** INCOMPLETE (stops at Old French dozaine; the text goes on to doze + -aine < Latin duodecim)
- s080 "The minister denied that any money had been wasted.": **wasted** UNSURE (the appendix has no entry text for waste or wasted; the chain Frankish *woestijan < PIE *wasto- with no Latin vastare cannot be checked)
- s081 "Preheat the oven to 180 degrees and grease a baking tin.": **Preheat** INCOMPLETE (pre- (Latin prae-) is not drawn, and heat is the noun chain (OE haetu) whereas the verb to preheat comes from heat the verb (OE haetan))
- s111 "Stir the porridge with a wooden spoon so it doesn't stick.": **porridge** INCOMPLETE (stops at Middle English potage; the text gives Anglo-Norman/Old French potage < pot + -age, so the family should be Latin & Romance)
- s156 "rofl i can't even": **rofl** WRONG-FAMILY (an abbreviation formed in English should count as Germanic, not Unknown; the note also reads oddly ('ran out for lunch') and drops 'laughing')
- s204 "We booked a room with a view of the harbour.": **booked** INCOMPLETE (stops at Old English bocian; the text says it is from the noun book (OE boc < PWG *bok < PGmc *boks))
