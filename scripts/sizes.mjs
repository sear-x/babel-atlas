// Reports gzipped sizes of the built site (dist/): JS, CSS and every data file.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const gz = (f) => gzipSync(readFileSync(f), { level: 9 }).length / 1024;
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const q = join(d, f);
    statSync(q).isDirectory() ? walk(q) : files.push(q);
  }
})('dist/data');
const rows = files.map((f) => [f.split(String.fromCharCode(92)).join('/'), statSync(f).size / 1024, gz(f)]).sort((a, b) => b[2] - a[2]);
console.log('Largest data files (raw KB / gzip KB):');
for (const r of rows.slice(0, 5)) console.log(`  ${r[0]}  ${r[1].toFixed(1)} / ${r[2].toFixed(1)}`);
console.log(`Data files: ${rows.length}, total gzip ${rows.reduce((a, r) => a + r[2], 0).toFixed(1)} KB`);
for (const f of readdirSync('dist/assets').filter((f) => /\.(js|css)$/.test(f))) {
  console.log(`${f}: ${(statSync('dist/assets/' + f).size / 1024).toFixed(1)} KB raw, ${gz('dist/assets/' + f).toFixed(1)} KB gzip`);
}
