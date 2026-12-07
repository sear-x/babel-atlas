// Counts words whose chains contain forms in rare Unicode blocks. Usage: node scripts-scan.cjs
const fs = require('fs'); const path = require('path'); const REPO = path.join(__dirname, '..', '..', '..'); const dir = path.join(REPO, 'public', 'data', 'words') + path.sep;
const BLOCKS = {
  Brahmi: [0x11000, 0x1107F], Kharoshthi: [0x10A00, 0x10A5F], 'Inscriptional Pahlavi': [0x10B60, 0x10B7F], 'Book Pahlavi/Psalter': [0x10B80, 0x10BAF],
  'Old Persian cuneiform': [0x103A0, 0x103DF], 'Sumerian/Akkadian cuneiform': [0x12000, 0x1254F], Phoenician: [0x10900, 0x1091F], Gothic: [0x10330, 0x1034F],
  'Egyptian hieroglyphs': [0x13000, 0x1342F], 'Linear B': [0x10000, 0x100FF], Avestan: [0x10B00, 0x10B3F], Ugaritic: [0x10380, 0x1039F],
};
const res = {}; for (const k in BLOCKS) res[k] = { words: [], langs: new Set(), formExamples: [] };
let total = 0;
for (const f of fs.readdirSync(dir)) {
  const j = JSON.parse(fs.readFileSync(dir + f, 'utf8'));
  for (const [w, e] of Object.entries(j)) {
    total++; if (!Array.isArray(e)) continue;
    const seen = new Set();
    for (const h of e) for (const ch of h[1]) { const cp = ch.codePointAt(0); for (const [k, [a, b]] of Object.entries(BLOCKS)) if (cp >= a && cp <= b) { if (!seen.has(k)) { seen.add(k); res[k].words.push(w); res[k].langs.add(h[0]); if (res[k].formExamples.length < 3) res[k].formExamples.push(`${w}: ${h[0]} ${h[1]}`); } } }
  }
}
console.log('entries scanned', total);
// frequency rank from lemmas.json if present
let rank = {}; try { const lem = JSON.parse(fs.readFileSync(path.join(REPO, 'public', 'data', 'lemmas.json'), 'utf8')); if (Array.isArray(lem)) lem.forEach((w, i) => rank[Array.isArray(w) ? w[0] : w] = i); else Object.keys(lem).forEach((w, i) => rank[w] = lem[w]); } catch (e) { console.log('no rank', e.message); }
for (const [k, v] of Object.entries(res)) {
  const ws = v.words.filter(w => /^[a-z]+$/.test(w)).sort((a, b) => (rank[a] ?? 1e9) - (rank[b] ?? 1e9));
  console.log(k.padEnd(28), String(v.words.length).padStart(5), 'words | langs', [...v.langs].join(','), '| top simple words:', ws.slice(0, 6).join(', '), '| ex', v.formExamples[0]);
}
