// Checks the single-file build for real: opens standalone/babel-atlas.html from disk (file://) in Chromium
// with the network switched off, and
//   1. plays a share link (#s=…) all the way to the atlas, without skipping;
//   2. opens a word card;
//   3. saves the image (one PNG, portrait; then landscape from the shape control), drawn with the real fonts;
//   4. copies the share link and opens it in a fresh page: same sentence;
//   5. types a new sentence with other first letters and traces it (more embedded word files);
// and fails on any console error or any request that is not to the file itself (data:/blob: URLs are in-page).
// Usage: npm run build:standalone && node scripts/standalone-check.mjs
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const FILE = resolve('standalone/babel-atlas.html');
if (!existsSync(FILE)) throw new Error('Run npm run build:standalone first');
const OUT = 'docs/screens/';
const SAVE = process.env.SAVE_DIR || 'test-results/standalone';
mkdirSync(SAVE, { recursive: true });
const SENTENCE = 'The admiral drank coffee and tea with sugar on a sofa';
const enc = (s) => '#s=' + encodeURIComponent(s).replace(/%20/g, '+');
const url = pathToFileURL(FILE).href;

const raw = statSync(FILE).size;
const gz = gzipSync(readFileSync(FILE), { level: 9 }).length;
console.log(`file: ${url}\nsize: ${(raw / 1048576).toFixed(2)} MB raw, ${(gz / 1048576).toFixed(2)} MB gzipped`);

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, offline: true, permissions: ['clipboard-read', 'clipboard-write'] });
const requests = [];
const errors = [];
const problems = [];
// any http(s)/ws request would be refused (and is counted below)
await ctx.route(/^(https?|wss?):/, (r) => r.abort());
const watch = (page) => {
  page.on('request', (r) => requests.push(r.url()));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
};
const check = (ok, what) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${what}`);
  if (!ok) problems.push(what);
};

// 0. first paint of the landing screen, from disk, and no word data unpacked for it (review round 3)
{
  const p0 = await ctx.newPage();
  watch(p0);
  await p0.goto(url, { waitUntil: 'load' });
  await p0.waitForTimeout(2500);
  const m = await p0.evaluate(() => ({
    fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? -1,
    left: [...document.querySelectorAll('script[data-file^="data/words/"]')].length,
    phase: document.body.dataset.phase,
    title: document.getElementById('title')?.getBoundingClientRect().height ?? 0,
  }));
  check(m.fcp > 0 && m.fcp < 1000, `landing first paint ${m.fcp.toFixed(0)} ms after opening the file (target under 1 s)`);
  check(m.left >= 26, `landing needs no word data: ${m.left} word files still packed`);
  check(m.phase === 'idle' && m.title > 0, 'landing waits for the visitor (no auto-play)');
  await p0.close();
}
// review round 4 raised the limit from 1.5 to 1.6 MB; Phase 2 raised it to 2.1 MB for the rebuilt data, the fonts for
// old forms (Greek, extended Latin, IPA: about 230 KB once embedded) and the licence texts, as PLAN.md P2.5 expected
// Phase 3 (planner's review round 1): raised to 2.6 MB for the 50,000-word list of P3.2 item 10 (the planner
// accepted its cost rather than cut words); any free saving is still taken
check(raw <= 2.6 * 1048576, `file size ${(raw / 1048576).toFixed(3)} MB (target at most 2.6 MB)`);
// Phase 2 item 21: the full licence texts travel inside the file (About dialog, collapsed)
{
  const html = readFileSync(FILE, 'utf8');
  const has = ['The MIT License', 'SIL OPEN FONT LICENSE Version 1.1', 'gsap.com/standard-license', 'CC BY-SA 4.0', 'Permission to use, copy, modify, and/or distribute'].filter((t) => !html.includes(t));
  check(has.length === 0, `licence texts inside the file${has.length ? ' — missing: ' + has.join(', ') : ''}`);
}

const page = await ctx.newPage();
watch(page);
const t0 = Date.now();
await page.goto(url + enc(SENTENCE), { waitUntil: 'load' });
await page.waitForSelector('body[data-phase="lift"], body[data-phase="migrate"]', { timeout: 15000 });
const tLift = Date.now() - t0;
await page.waitForTimeout(5000);
await page.screenshot({ path: OUT + 'standalone-flight.png' });
await page.waitForSelector('body[data-state="atlas"]', { timeout: 120000 });
check(true, `played the share link to the atlas without skipping (lift-off ${tLift} ms, atlas at ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
await page.waitForTimeout(2000);
const sentence = await page.textContent('#atlas-sentence');
check(sentence === SENTENCE, `atlas shows the sentence ("${sentence}")`);
check(/%/.test(await page.textContent('#atlas-stats')), 'atlas stats shown');
check(/Wiktionary/.test(await page.textContent('.atlas__credit')), 'CC BY-SA credit shown');
await page.screenshot({ path: OUT + 'standalone-atlas.png' });

await page.click('#atlas-sentence button[data-w="3"]');
await page.waitForSelector('#wordcard:not([hidden])', { timeout: 5000 });
await page.waitForTimeout(1200);
const card = await page.textContent('#wordcard');
check(/coffee/i.test(card) && /Arabic/.test(card), 'word card for "coffee" opens and shows its chain (…Arabic)');
await page.screenshot({ path: OUT + 'standalone-wordcard.png' });
await page.keyboard.press('Escape');
await page.waitForTimeout(600);

const files = [];
page.on('download', async (d) => {
  const name = d.suggestedFilename();
  await d.saveAs(`${SAVE}/${name}`);
  files.push(`${name} (${(statSync(`${SAVE}/${name}`).size / 1024).toFixed(0)} KB)`);
});
await page.click('#save-btn');
for (let i = 0; i < 120 && files.length < 1; i++) await page.waitForTimeout(150);
await page.waitForTimeout(600);
check(files.length === 1 && /1200x1500/.test(files[0] ?? ''), `Save image downloaded one portrait PNG: ${files.join(', ')}`);
await page.click('#save-shape button[data-shape="wide"]');
await page.click('#save-btn');
for (let i = 0; i < 120 && files.length < 2; i++) await page.waitForTimeout(150);
check(files.length === 2 && /1200x630/.test(files[1] ?? ''), `Landscape chosen: one wide PNG (${files[1] ?? 'none'})`);
const fonts = await page.evaluate(() => document.body.dataset.posterFonts);
check(fonts === 'true', 'images drawn with the real fonts (Fraunces, Inter, JetBrains Mono)');

// Phase 2 item 14: no public address in the standalone file, so no Copy link; a #s= link still replays
check(await page.isHidden('#copy-btn'), 'Copy link is hidden (no public address set)');
const link = page.url().split('#')[0] + (await page.evaluate(() => location.hash));
const p2 = await ctx.newPage();
watch(p2);
await p2.goto(link, { waitUntil: 'load' });
await p2.waitForSelector('body[data-phase="lift"], body[data-phase="migrate"]', { timeout: 15000 });
await p2.click('#skip-btn');
await p2.waitForSelector('body[data-state="atlas"]');
check((await p2.textContent('#atlas-sentence')) === SENTENCE, 'the copied link replays the same sentence in a fresh page');
await p2.close();

// a typed sentence whose words start with other letters (other embedded word files)
await page.click('#again-btn');
await page.waitForTimeout(800);
const typed = 'Zealous yaks quietly juggle violins';
await page.fill('#sentence', typed);
await page.click('#trace-btn');
await page.waitForSelector('body[data-phase="lift"], body[data-phase="migrate"]', { timeout: 15000 });
await page.click('#skip-btn');
await page.waitForSelector('body[data-state="atlas"]');
await page.waitForTimeout(1200);
const typedAtlas = await page.textContent('#atlas-sentence');
check(typedAtlas === typed, `typed sentence traced to the atlas ("${typedAtlas}")`);

const outside = requests.filter((u) => !/^(file|data|blob):/.test(u));
const fileReqs = requests.filter((u) => u.startsWith('file:'));
check(outside.length === 0, `network requests: ${outside.length}${outside.length ? ' → ' + outside.slice(0, 5).join(', ') : ''}`);
console.log(`     (requests to the file itself: ${fileReqs.length} — the page loads; data:/blob: in-page URLs: ${requests.length - outside.length - fileReqs.length})`);
check(errors.length === 0, `console errors: ${errors.length}`);
for (const e of errors) console.log('     error: ' + e);

await browser.close();
console.log(problems.length ? `\n${problems.length} problem(s)` : '\nall checks passed');
process.exit(problems.length ? 1 : 0);
