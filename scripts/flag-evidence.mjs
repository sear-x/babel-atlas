// Helper for the flag whitelist (P2.3 item 3): for each chain flagged "Germanic-line step followed by
// Latin/Greek/Romance", quote the part of the entry's own etymology text that links the two steps, so
// each case can be checked and whitelisted with a reason.  node scripts/flag-evidence.mjs > out.json
import { readFileSync } from 'node:fs';
const flags = JSON.parse(readFileSync('data/flags.json', 'utf8'));
const rows = new Map(readFileSync('data/chains-top10k.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l)).map((r) => [r.word, r]));
const LANGS = JSON.parse(readFileSync('data/languages.json', 'utf8'));
const out = [];
for (const f of flags) {
  if (!f.flags.some((x) => x.startsWith('a'))) continue;
  const text = (f.text || rows.get(f.word)?.text || '').replace(/^Etymology tree\n[\s\S]*?\n(?=[A-Z][^\n]{80,})/, '');
  const v = f.chain;
  const ev = [];
  for (let i = 1; i < v.length; i++) {
    const a = v[i - 1], b = v[i];
    if (!/^(ang|enm|gmw-pro|gem-pro|odt|dum|nl|frk|non|goh|gmh|osx|gml)$/.test(a[0])) continue;
    const fa = a[1].split(/[,/]/)[0].replace(/^\*/, '');
    const fb = b[1].split(/[,/]/)[0].replace(/^\*/, '');
    const ia = text.indexOf(fa), ib = ia >= 0 ? text.indexOf(fb, ia + fa.length) : -1;
    ev.push({ step: `${LANGS[a[0]]?.name} ${a[1]} -> ${LANGS[b[0]]?.name} ${b[1]}`, quote: ia >= 0 && ib >= 0 && ib - ia < 400 ? text.slice(Math.max(0, ia - 30), ib + fb.length) : null });
  }
  out.push({ word: f.word, rank: f.rank, ev });
}
console.log(JSON.stringify(out, null, 1));
