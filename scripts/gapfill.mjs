// Phase 2 (P2.3 item 1, "Jumps"): for chains that go from a language attested after 500 CE straight to a
// proto-language, look up the earlier language's own Wiktionary entry through the MediaWiki API and take
// the steps in between from its etymology, if they lead to the same proto-language.
// Only for words in the top 10,000. One request at a time, a generic User-Agent, a pause between requests,
// back-off on rate limits. Responses are cached in data/raw/wiktionary-api/ (untrusted: parsed as JSON and
// wikitext only, never executed). Output: data/gapfill.json, read by scripts/build-data.mjs.
// Run after a data build (it reads data/chains-top10k.jsonl):  node scripts/gapfill.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { normCode } from './lib/chain.mjs';

const LANGS = Object.fromEntries(Object.entries(JSON.parse(readFileSync('data/languages.json', 'utf8'))).filter(([k]) => !k.startsWith('_')));
const CACHE = 'data/raw/wiktionary-api';
mkdirSync(CACHE, { recursive: true });
const UA = 'etymology-map-data-build/1.0 (static site; one-off gap fill, one request at a time)';
const PAUSE_MS = 1100;

const rows = readFileSync('data/chains-top10k.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const jumps = [];
const seen = new Set();
for (const r of rows) {
  if (!r.base || seen.has(r.base) || !Array.isArray(r.chain) || r.override) continue;
  seen.add(r.base);
  r.chain.forEach((h, i) => {
    if (!i || !String(h[2]).includes('~')) return;
    const p = r.chain[i - 1];
    const P = LANGS[p[0]], H = LANGS[h[0]];
    if (P && !P.recon && P.from >= 500 && H?.recon && /^Proto-/.test(H.name) && p[2] !== 'root') jumps.push({ word: r.base, prev: p, next: h });
  });
}
console.log(`${jumps.length} jumps to try`);

/** Wiktionary page title for a form in a language (macrons etc. are not part of Latin/Old English titles). */
function pageTitle(code, form) {
  let f = form.replace(/^\*/, '');
  if (/^(la|la-.+|ang|itc-ola|enm|gem-pro|gmw-pro|ine-pro|itc-pro)$/.test(code)) f = f.normalize('NFD').replace(/[\u0304\u0306]/g, '').normalize('NFC');
  if (code === 'ang') f = f.replace(/ġ/g, 'g').replace(/ċ/g, 'c').replace(/Ġ/g, 'G').replace(/Ċ/g, 'C');
  const L = LANGS[code];
  if (form.startsWith('*') || L?.recon) return `Reconstruction:${L.name}/${f}`;
  return f;
}

let last = 0;
async function api(title) {
  const key = createHash('sha1').update(title).digest('hex');
  const file = `${CACHE}/${key}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = last + PAUSE_MS * (attempt + 1) - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const url = `https://en.wiktionary.org/w/api.php?action=parse&format=json&formatversion=2&prop=wikitext&redirects=1&maxlag=5&page=${encodeURIComponent(title)}`;
    let res;
    try { res = await fetch(url, { headers: { 'User-Agent': UA, 'Api-User-Agent': UA } }); } catch { continue; }
    if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue; }
    const j = await res.json().catch(() => null);
    if (j?.error?.code === 'maxlag') { await new Promise((r) => setTimeout(r, 5000 * (attempt + 1))); continue; }
    const out = { title, wikitext: typeof j?.parse?.wikitext === 'string' ? j.parse.wikitext : null };
    writeFileSync(file, JSON.stringify(out));
    return out;
  }
  return { title, wikitext: null };
}

/** The wikitext of one language's section. */
function section(wikitext, langName) {
  const re = new RegExp(`(^|\\n)==\\s*${langName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*==\\s*\\n`);
  const m = re.exec(wikitext);
  if (!m) return wikitext.startsWith('{{') || /Reconstruction/.test(wikitext) ? wikitext : null;
  const start = m.index + m[0].length;
  const rest = wikitext.slice(start);
  const end = rest.search(/\n==[^=]/);
  return end < 0 ? rest : rest.slice(0, end);
}

/** Ancestor templates {{inh|...}}, {{bor|...}}, {{der|...}} in order, as [name, srcLang, term]. */
function templates(text) {
  const out = [];
  const re = /\{\{\s*(inh\+?|bor\+?|der\+?|lbor|ubor|uder|inh-lite|der-lite|etymon)\s*\|([^{}]*)\}\}/g;
  let m;
  while ((m = re.exec(text))) {
    const parts = m[2].split('|').filter((p) => !/^\w+=/.test(p));
    if (m[1] === 'etymon') {
      // {{etymon|fro|:inh|la:francus<id:…>}}: one step, keyword then lang:term
      const kw = (parts[1] || '').replace(/^:/, '');
      const lt = (parts[2] || '').replace(/<[^>]*>/g, '');
      const i = lt.indexOf(':');
      if (!/^(inh|bor|der|lbor|ubor|slbor)$/.test(kw) || i < 1) continue;
      out.push({ name: kw, target: parts[0], src: normCode(lt.slice(0, i)), term: lt.slice(i + 1).trim(), at: m.index });
      continue;
    }
    out.push({ name: m[1], target: parts[0], src: normCode(parts[1]), term: (parts[2] || '').replace(/<[^>]*>/g, '').trim(), at: m.index });
  }
  return out;
}

/** Steps from (code, form) towards proto-language `goal`, following entries up to `depth` deep. */
async function stepsToward(code, form, goal, depth) {
  const L = LANGS[code];
  if (!L || depth < 0) return null;
  const { wikitext } = await api(pageTitle(code, form.split(',')[0].trim()));
  if (!wikitext) return null;
  const sec = section(wikitext, L.name);
  if (!sec) return null;
  const blocks = sec.split(/\n===\s*Etymology[^=]*===\s*\n/);
  for (const b of blocks) {
    const ts = templates(b).filter((t) => t.target === code);
    if (!ts.length) continue;
    const k = ts.findIndex((t) => t.src === goal);
    const upto = k > 0 ? ts.slice(0, k) : ts.slice(0, 1); // reached: all steps before the goal; else follow the first step
    if (k === 0) return [];
    const steps = [];
    let prev = code, ok = true;
    for (const t of upto) {
      const T = LANGS[t.src], P = LANGS[prev];
      if (!T || !t.term || t.term === '-' || t.src === prev || !(T.from <= P.to)) { ok = false; break; }
      let f = t.term;
      if (T.recon && !f.startsWith('*')) f = '*' + f;
      let c = P.parent, anc = false;
      for (let i = 0; c && i < 25; i++) { if (c === t.src) { anc = true; break; } c = LANGS[c]?.parent; }
      steps.push([t.src, f, t.name.startsWith('bor') || t.name === 'lbor' || t.name === 'ubor' || (!anc && !t.name.startsWith('inh')) ? 'bor' : 'inh']);
      prev = t.src;
    }
    if (!ok || !steps.length) continue;
    if (k > 0) return steps;
    const more = await stepsToward(prev, steps[steps.length - 1][1], goal, depth - 1);
    if (more) return [...steps, ...more];
  }
  return null;
}

const fill = {};
let filled = 0, tried = 0;
for (const j of jumps) {
  const [prevCode, prevForm] = j.prev;
  const nextCode = j.next[0];
  const L = LANGS[prevCode];
  if (!L) continue;
  tried++;
  // follow the earlier language's entry (and up to two more) until the same proto-language is reached
  const insert = await stepsToward(prevCode, prevForm, nextCode, 2);
  // keep only plain inheritance fills (a skipped Old English stage, say); anything that adds a borrowing or
  // a form list is too easy to get wrong without a human check, so those stay marked "ultimately"
  if (insert && insert.length && insert.every((s) => s[2] === 'inh' && !s[1].includes(','))) {
    fill[j.word] = { after: prevCode, insert, source: `en.wiktionary.org: ${pageTitle(prevCode, prevForm)} (${L.name} section)` };
    filled++;
  }
  if (tried % 10 === 0) console.log(`  ${tried}/${jumps.length} tried, ${filled} filled`);
}
writeFileSync('data/gapfill.json', JSON.stringify({ _about: 'Steps filled into "ultimately" jumps from the earlier language\'s own Wiktionary entry (MediaWiki API, scripts/gapfill.mjs). CC BY-SA 4.0, Wiktionary contributors.', ...fill }, null, 1));
console.log(`Done: ${tried} jumps tried, ${filled} filled, ${tried - filled} left marked "ultimately".`);
