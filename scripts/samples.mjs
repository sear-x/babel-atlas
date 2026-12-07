// Saves sample posters by clicking the real "Save image" button and catching the downloads.
// Also checks: posters were drawn with the real fonts, and a copied link replays the same sentence.
// Usage: node scripts/samples.mjs <baseUrl>
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:5174/';
mkdirSync('docs/samples', { recursive: true });
const SENTENCES = [
  'The admiral drank coffee and tea with sugar on a sofa',
  'A shy kangaroo ate chocolate and tomatoes in the kindergarten',
  'Philosophy and algebra were born under the same stars',
];
const enc = (s) => '#s=' + encodeURIComponent(s).replace(/%20/g, '+');

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let problems = 0;
for (const s of SENTENCES) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + enc(s), { waitUntil: 'load' });
  await page.waitForSelector('body[data-phase="migrate"], body[data-phase="lift"]', { timeout: 15000 });
  await page.click('#skip-btn');
  await page.waitForSelector('body[data-state="atlas"]');
  await page.waitForTimeout(800);
  const files = [];
  page.on('download', async (d) => {
    const name = d.suggestedFilename();
    await d.saveAs('docs/samples/' + name);
    files.push(name);
  });
  await page.click('#save-btn');
  for (let i = 0; i < 100 && files.length < 2; i++) await page.waitForTimeout(150);
  const fonts = await page.evaluate(() => document.body.dataset.posterFonts);
  // copy link, then open it in a fresh page and compare the replayed sentence
  await page.click('#copy-btn');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const p2 = await ctx.newPage();
  await p2.goto(link, { waitUntil: 'load' });
  await p2.waitForSelector('body[data-phase="migrate"], body[data-phase="lift"]', { timeout: 15000 });
  await p2.click('#skip-btn');
  await p2.waitForSelector('body[data-state="atlas"]');
  const replayed = await p2.evaluate(() => document.getElementById('atlas-sentence').textContent);
  const same = replayed === s;
  console.log(`"${s}"\n   downloads: ${files.join(', ') || 'NONE'}\n   fonts loaded for poster: ${fonts}\n   link: ${link}\n   replayed sentence matches: ${same}${same ? '' : ` (got "${replayed}")`}\n   console errors: ${errors.length}`);
  for (const e of errors) console.log('   error: ' + e);
  if (files.length < 2 || fonts !== 'true' || !same || errors.length) problems++;
  await ctx.close();
}
await browser.close();
process.exit(problems ? 1 : 0);
