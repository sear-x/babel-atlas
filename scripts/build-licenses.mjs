// Phase 2 item 21: writes LICENSES.md from the licence files shipped with each library and font, so the
// texts are exactly the ones that came with the code. The page shows the same file, collapsed, in the
// About dialog (vite.config.ts puts it there), so the built page and the standalone file carry it too.
// Run: node scripts/build-licenses.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const nm = (p) => readFileSync(new URL(`../node_modules/${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n').trim();
const ver = (p) => JSON.parse(nm(`${p}/package.json`)).version;

const fonts = ['fraunces', 'inter', 'jetbrains-mono'].map((f) => {
  const text = nm(`@fontsource-variable/${f}/LICENSE`);
  const [first, ...rest] = text.split('\n');
  return { f, copyright: first.trim(), ofl: rest.join('\n').trim() };
});
if (new Set(fonts.map((x) => x.ofl)).size !== 1) throw new Error('the three fonts carry different OFL texts: include each in full');

// GSAP ships no separate licence file; this is the notice at the top of its code, word for word
const gsapNotice = nm('gsap/gsap-core.js').match(/\/\*!\n([\s\S]*?)\*\//)[1].replace(/^ ?\* ?/gm, '').trim();

const out = `# Licences

Babel Atlas is built from the parts below. Each licence text is copied from the package it came with.

## The word data (CC BY-SA 4.0)

The etymology chains in \`public/data/\` (and inside the standalone file) are derived from
[Wiktionary](https://en.wiktionary.org/), by Wiktionary contributors, via the kaikki.org (Wiktextract)
English extract, with some gaps filled from Wiktionary itself and some chains corrected by hand. Wiktionary
text is licensed under the Creative Commons Attribution-ShareAlike 4.0 International licence
(https://creativecommons.org/licenses/by-sa/4.0/). The derived word data is therefore also licensed
**CC BY-SA 4.0**: you may share and adapt it, with credit to the Wiktionary contributors and under the same
licence. Changes made: the entries' etymology text was turned into chains of languages, places and dates,
shortened, and in places corrected.

Word frequencies: wordfreq by Robyn Speer, CC BY-SA 4.0 (https://github.com/rspeer/wordfreq).

## three.js ${ver('three')} (MIT)

\`\`\`
${nm('three/LICENSE')}
\`\`\`

## GSAP ${ver('gsap')} (GreenSock standard "no charge" licence)

GSAP comes without a separate licence file. Its notice reads:

\`\`\`
${gsapNotice}
\`\`\`

The full terms are published at https://gsap.com/standard-license; they are not copied here because the package does not include them.

## topojson-client ${ver('topojson-client')} (ISC)

\`\`\`
${nm('topojson-client/LICENSE')}
\`\`\`

## world-atlas ${ver('world-atlas')} (ISC), map data from Natural Earth (public domain)

\`\`\`
${nm('world-atlas/LICENSE')}
\`\`\`

The coastlines are Natural Earth data (https://www.naturalearthdata.com/), which is in the public domain.

## Fonts: Fraunces, Inter, JetBrains Mono (SIL Open Font License 1.1)

${fonts.map((x) => `- ${x.f === 'fraunces' ? 'Fraunces' : x.f === 'inter' ? 'Inter' : 'JetBrains Mono'}: ${x.copyright}`).join('\n')}

The three fonts carry the same licence text:

\`\`\`
${fonts[0].ofl}
\`\`\`
`;
writeFileSync(new URL('../LICENSES.md', import.meta.url), out);
console.log(`LICENSES.md: ${out.length.toLocaleString('en-US')} characters`);
