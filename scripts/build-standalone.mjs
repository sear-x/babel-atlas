// Builds ONE self-contained file, standalone/babel-atlas.html, that works when opened straight from disk
// (file://) with no server and no network: all JavaScript, CSS, fonts (Latin subsets only) and every data
// file are inside it. Run with `npm run build:standalone`.
//
// How: Vite builds the app in mode "standalone" (src/data/source.ts then reads data from embedded blocks
// instead of fetching), with every asset inlined; this script then pastes the CSS into the HTML and adds
// the JavaScript and one block per data file.
//
// Review round 3 (weight and first paint): the JavaScript and every data file are stored compressed
// (deflate, written as base64). The page's HTML and CSS paint first; a small loader then unpacks the code
// with the browser's own DecompressionStream, and each data file is unpacked only when the app first
// asks for it (the word list for "t" only when a sentence has a word starting with "t").
import { build } from 'vite';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { deflateRawSync, gzipSync } from 'node:zlib';

const OUT_DIR = 'dist-standalone';
const TARGET = 'standalone/babel-atlas.html';

rmSync(OUT_DIR, { recursive: true, force: true });
await build({
  mode: 'standalone',
  logLevel: 'warn',
  publicDir: false, // the data files are embedded below, not copied next to the page
  build: {
    outDir: OUT_DIR,
    emptyOutDir: true,
    assetsInlineLimit: () => true, // fonts become data: URLs inside the CSS
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: { output: { codeSplitting: false } },
  },
});

// ---------- paste JS and CSS into the page ----------
let html = readFileSync(join(OUT_DIR, 'index.html'), 'utf8');
const assets = readdirSync(join(OUT_DIR, 'assets'));
const jsFiles = assets.filter((f) => f.endsWith('.js'));
const cssFiles = assets.filter((f) => f.endsWith('.css'));
const other = assets.filter((f) => !/\.(js|css)$/.test(f));
if (jsFiles.length !== 1 || cssFiles.length !== 1 || other.length) {
  throw new Error(`Expected one JS and one CSS file and nothing else, got: ${assets.join(', ')}`);
}

const js = readFileSync(join(OUT_DIR, 'assets', jsFiles[0]), 'utf8');
const css = readFileSync(join(OUT_DIR, 'assets', cssFiles[0]), 'utf8');
if (/url\((?!["']?(data:|#|%23))/.test(css)) throw new Error('CSS still points at an outside file');

html = html.replace(/<script type="module" crossorigin src="[^"]+"><\/script>\s*/, '');
html = html.replace(/<link rel="stylesheet" crossorigin href="[^"]+">\s*/, '');
if (/src="\.\/assets|href="\.\/assets/.test(html)) throw new Error('HTML still links to a built asset');

// favicon as a data URL. Phase 3 visual item 10: the social-preview tags stay when the page was built with a
// public address (VITE_PUBLIC_URL: absolute og:image and og:url, the hosted og.png); a relative og:image is dropped
const favicon = readFileSync('public/favicon.svg');
html = html.replace(/href="(\.\/)?favicon\.svg"/, `href="data:image/svg+xml;base64,${favicon.toString('base64')}"`);
html = html.replace(/\s*<meta property="og:image" content="(?!https?:)[^"]*"[^>]*>/, '');
// "Babel Atlas" in the top bar starts over; "./" would open the folder listing on file://, "?" reloads this file
html = html.replace('class="mark" href="./"', 'class="mark" href="?"');

// ---------- data blocks: one per file, compressed, unpacked on first use ----------
/** deflate + base64. Base64 has no "<", so no content can ever close its block early. */
const pack = (buf) => deflateRawSync(buf, { level: 9 }).toString('base64');
const blocks = [];
let dataRaw = 0;
let dataPacked = 0;
(function walk(dir) {
  for (const f of readdirSync(dir).sort()) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else {
      if (f === 'LICENSE.txt') continue; // the data's licence label; the standalone carries it in the About dialog
      if (!/\.(json|bin)$/.test(f)) throw new Error(`Unexpected data file ${p}`);
      const key = relative('public', p).split('\\').join('/'); // e.g. "data/words/a.json"
      const buf = readFileSync(p);
      if (f.endsWith('.json')) JSON.parse(buf.toString('utf8')); // fail the build on a broken file
      const b64 = pack(buf);
      dataRaw += buf.length;
      dataPacked += b64.length;
      blocks.push(`<script type="application/x-babel-data" data-file="${key}">${b64}</script>`);
    }
  }
})('public/data');

// ---------- the code: compressed too, unpacked and started by a small loader ----------
const jsPacked = pack(Buffer.from(js, 'utf8'));
// Phase 2 item 16: no top-level await, and DecompressionStream only after the page's own feature check
// (index.html) has said this browser can run the app; otherwise the plain message stays on screen
const loader = `<script type="module">
if (window.__babelOk !== false) (async () => {
  const t = document.getElementById('babel-code');
  const b = atob(t.textContent);
  t.remove();
  const u = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i);
  const code = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  const s = document.createElement('script');
  s.type = 'module';
  s.src = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  document.body.appendChild(s);
})();
</script>`;

const head = `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`;
const body = blocks.join('\n') + `\n<script type="application/x-babel-code" id="babel-code">${jsPacked}</script>\n` + loader;
// function replacers: with a plain string, "$&", "$'"… inside the minified code would be read as patterns
html = html.replace('</head>', () => `${head}\n</head>`).replace('</body>', () => `${body}\n</body>`);

const notice = `<!--
  Babel Atlas — standalone file (open it in a browser straight from disk; no network needed).

  Etymology data: Wiktionary contributors (https://en.wiktionary.org/), licensed CC BY-SA 4.0
  (https://creativecommons.org/licenses/by-sa/4.0/), from the kaikki.org (Wiktextract) English extract of the
  2026-10-01 Wiktionary dump, with a few gaps filled from Wiktionary itself and some hand-corrected chains.
  Histories are shown as recorded in Wiktionary; places and dates are approximate; some paths are uncertain.
  The word data embedded in this file is a derived work and is shared under the same licence, CC BY-SA 4.0.
  Word frequencies (used to choose the word list): wordfreq, CC BY-SA 4.0.
  Map: Natural Earth via world-atlas (public domain).
  Fonts: Fraunces, Inter, JetBrains Mono (SIL Open Font License 1.1), Latin subsets.
  Code libraries: three.js (MIT), GSAP (GreenSock standard licence).
-->
`;
html = html.replace(/^<!doctype html>\s*/i, (m) => m.trimEnd() + '\n' + notice);
if (!html.startsWith('<!doctype html>')) throw new Error('Doctype missing');

mkdirSync('standalone', { recursive: true });
writeFileSync(TARGET, html);
rmSync(OUT_DIR, { recursive: true, force: true });

const raw = Buffer.byteLength(html);
const gz = gzipSync(html, { level: 9 }).length;
console.log(`${TARGET}: ${(raw / 1048576).toFixed(2)} MB raw, ${(gz / 1048576).toFixed(2)} MB gzipped`);
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`  data: ${blocks.length} files, ${kb(dataRaw)} → ${kb(dataPacked)} packed; JS ${kb(js.length)} → ${kb(jsPacked.length)} packed; CSS+fonts ${kb(css.length)}`);
