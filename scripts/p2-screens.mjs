// Phase 2 screenshots (PLAN.md P2.4): docs/screens/p2-*.png at 1440×900, 1920×1080 and 390×844.
// Landing, flight and atlas for two sentences, a word card, the flat map, the unsupported-browser message
// and one poster. Needs a running server: node scripts/p2-screens.mjs [base URL, default http://localhost:5174]
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:5174';
const OUT = 'docs/screens/';
mkdirSync(OUT, { recursive: true });
const enc = (s) => '#s=' + encodeURIComponent(s).replace(/%20/g, '+');
const SENTENCES = {
  admiral: 'The admiral drank coffee and tea with sugar on a sofa',
  bread: 'I went to the shop and bought some bread and milk',
};
const SIZES = {
  '1440': { viewport: { width: 1440, height: 900 } },
  '1920': { viewport: { width: 1920, height: 1080 } },
  '390': { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] }); // as in playwright.config.ts
const shots = [];
const shot = async (page, name) => {
  await page.screenshot({ path: OUT + name });
  shots.push(name);
};
const errors = [];

for (const [size, opts] of Object.entries(SIZES)) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  for (const [key, sentence] of Object.entries(SENTENCES)) {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${size} ${key}: ${e}`));
    if (key === 'admiral') {
      await page.goto(BASE + '/');
      await page.waitForTimeout(3000);
      await shot(page, `p2-landing-${size}.png`);
    }
    await page.goto(BASE + '/' + enc(sentence));
    await page.waitForSelector('body[data-phase="migrate"]', { timeout: 30_000 });
    await page.waitForTimeout(6000);
    await shot(page, `p2-flight-${key}-${size}.png`);
    await page.click('#skip-btn');
    await page.waitForSelector('body[data-state="atlas"]');
    await page.waitForTimeout(2500);
    await shot(page, `p2-atlas-${key}-${size}.png`);
    if (key === 'admiral') {
      await page.click('#atlas-sentence button[data-w="1"]');
      await page.waitForTimeout(1800);
      await shot(page, `p2-wordcard-${size}.png`);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
      await page.click('#atlas-view button[data-view="flat"]');
      await page.waitForTimeout(2500);
      await shot(page, `p2-flatmap-${size}.png`);
      if (size === '1440') {
        const dl = page.waitForEvent('download');
        await page.click('#save-btn');
        const d = await dl;
        await d.saveAs(OUT + 'p2-poster-portrait.png');
        shots.push('p2-poster-portrait.png');
      }
    }
    await page.close();
  }
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    delete window.DecompressionStream;
  });
  await page.goto(BASE + '/');
  await page.waitForTimeout(800);
  await shot(page, `p2-unsupported-${size}.png`);
  await page.close();
  await ctx.close();
}
await browser.close();
writeFileSync(OUT + 'p2-screens.txt', shots.join('\n') + '\n');
console.log(`${shots.length} screenshots in ${OUT}`);
if (errors.length) {
  console.log('page errors:\n' + errors.join('\n'));
  process.exit(1);
}
