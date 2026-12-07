const fs = require('fs'); const path = require('path'); const dir = path.join(__dirname, '..', '..', '..', 'public', 'data', 'words') + path.sep;
const RARE = /[\u{10000}-\u{1FFFF}]/u; let withTr = 0, without = 0; const miss = [];
for (const f of fs.readdirSync(dir)) { const j = JSON.parse(fs.readFileSync(dir + f, 'utf8')); for (const [w, e] of Object.entries(j)) { if (!Array.isArray(e)) continue; for (const h of e) if (RARE.test(h[1])) { if (h[5]) withTr++; else { without++; miss.push(`${w}:${h[0]}:${h[1]}`); } } } }
console.log('rare-script hops with transliteration', withTr, 'without', without, miss.slice(0, 25).join(' | '));
