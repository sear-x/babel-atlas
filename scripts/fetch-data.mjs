// Phase 2: downloads the kaikki.org English extract of Wiktionary (Wiktextract) into data/raw/kaikki/.
// The file is treated as untrusted data: it is only stored here and later parsed as JSON lines.
// Licence of the data: CC BY-SA 4.0 (Wiktionary contributors); see LICENSES.md.
import { createWriteStream, existsSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { resolve } from 'node:path';

const URL = 'https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz';
const EXPECTED = 534186395; // size seen on 2026-12-04 (built from the 2026-10-01 Wiktionary dump)
const dir = resolve('data/raw/kaikki');
const out = resolve(dir, 'kaikki.org-dictionary-English.jsonl.gz');
mkdirSync(dir, { recursive: true });
if (existsSync(out) && statSync(out).size === EXPECTED) {
  console.log('Already downloaded:', out);
  process.exit(0);
}
console.log('Downloading', URL);
const res = await fetch(URL, { redirect: 'follow', headers: { 'User-Agent': 'dataset-fetch/1.0 (one-time download)' } });
if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText}`);
const part = out + '.part';
await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
const size = statSync(part).size;
if (size !== EXPECTED) console.warn(`Note: size ${size} differs from the size seen when this script was written (${EXPECTED}); the extract may have been rebuilt.`);
renameSync(part, out);
console.log('Saved', out, size, 'bytes');
