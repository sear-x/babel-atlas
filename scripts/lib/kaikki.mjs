// Reads the kaikki.org English extract (untrusted data: parsed as JSON only, never executed) and keeps a
// slim cache of what the etymology build needs: one line per English entry (word + part of speech +
// etymology section), with the etymology text, the etymology templates (name, arguments, expansion) and
// a few facts about the senses (first gloss, tags, alt_of/form_of targets).
import { createReadStream, createWriteStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const CACHE_VERSION = 3;

function slim(e) {
  const tmpl = [];
  for (const t of e.etymology_templates || []) {
    // the {{etymon}}/{{ety}} tree's expansion is a huge HTML blob; keep its arguments only
    const big = t.name === 'ety' || t.name === 'etymon';
    tmpl.push([t.name, t.args || {}, big ? '' : (t.expansion || '').slice(0, 300)]);
  }
  const senses = (e.senses || []).slice(0, 8).map((s) => {
    const o = { g: (s.glosses?.[0] || s.raw_glosses?.[0] || '').slice(0, 240) };
    if (s.tags?.length) o.t = s.tags;
    if (s.alt_of?.length) o.a = s.alt_of.map((x) => x.word);
    if (s.form_of?.length) o.f = s.form_of.map((x) => x.word);
    return o;
  });
  return {
    w: e.word,
    p: e.pos,
    n: e.etymology_number ?? null,
    x: (e.etymology_text || '').slice(0, 4000),
    T: tmpl,
    s: senses,
    k: e.senses?.length || 0,
  };
}

/** Builds (once) and loads the slim cache. Returns an array of slim entries in file order. */
export async function loadKaikki(gzPath, cachePath) {
  const stamp = `${CACHE_VERSION}:${statSync(gzPath).size}`;
  if (existsSync(cachePath)) {
    const txt = readFileSync(cachePath, 'utf8');
    const nl = txt.indexOf('\n');
    if (txt.slice(0, nl) === stamp) {
      const out = [];
      for (const line of txt.slice(nl + 1).split('\n')) if (line) out.push(JSON.parse(line));
      return out;
    }
  }
  console.log('Building slim cache from', gzPath, '(one pass over the 534 MB file)…');
  const rl = createInterface({ input: createReadStream(gzPath).pipe(createGunzip()), crlfDelay: Infinity });
  const ws = createWriteStream(cachePath);
  ws.write(stamp + '\n');
  const out = [];
  let n = 0;
  for await (const line of rl) {
    n++;
    if (!line.includes('"lang_code": "en"') && !line.includes('"lang_code":"en"')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.lang_code !== 'en' || typeof e.word !== 'string' || e.word.includes(' ') && e.word.split(' ').length > 4) continue;
    const s = slim(e);
    out.push(s);
    ws.write(JSON.stringify(s) + '\n');
    if (n % 200000 === 0) console.log(`  …${n} lines`);
  }
  await new Promise((r) => ws.end(r));
  console.log(`  ${n} lines read, ${out.length} English entries kept`);
  return out;
}
