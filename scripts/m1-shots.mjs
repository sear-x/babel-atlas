// Milestone 1: eight key screenshots of the built site (run `npm run build` first), into docs/screens/m1/.
// Usage: node scripts/m1-shots.mjs
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

const PORT = 4175;
const BASE = `http://localhost:${PORT}/`;
const OUT = 'docs/screens/m1/';
mkdirSync(OUT, { recursive: true });

const EUROPE = 'My sister bought a beautiful garden near the river';
const WORLD = 'A shy kangaroo ate chocolate and tomatoes in the kindergarten';
const AMBIGUOUS = 'Book a table and bring ten bucks';
const DESKTOP = { viewport: { width: 1440, height: 900 } };
const TABLET = { viewport: { width: 1024, height: 768 }, deviceScaleFactor: 1, hasTouch: true };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const enc = (s) => '#s=' + encodeURIComponent(s).replace(/%20/g, '+');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { shell: true, stdio: 'ignore' });
async function waitForServer() {
  for (let k = 0; k < 60; k++) {
    try { if ((await fetch(BASE)).ok) return; } catch { /* not up yet */ }
    await sleep(500);
  }
  throw new Error('preview server did not start');
}

const errors = [];
async function open(browser, opts, sentence) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && errors.push(`${sentence}: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`${sentence}: ${e}`));
  await page.goto(BASE + enc(sentence));
  await page.waitForSelector('body[data-phase="migrate"]', { timeout: 20_000 });
  return { ctx, page };
}
async function results(page) {
  await page.click('#skip-btn');
  await page.waitForSelector('body[data-state="atlas"]');
  await sleep(2600); // the camera settles
}
/** a moment well into the flight, held still */
async function midFlight(page, seconds) {
  await sleep(seconds * 1000);
  await page.keyboard.press(' ');
  await sleep(900);
}

try {
  await waitForServer();
  const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
  const shot = async (page, name) => { await page.screenshot({ path: OUT + name }); console.log('wrote', OUT + name); };

  { const { ctx, page } = await open(browser, DESKTOP, EUROPE); await results(page); await shot(page, '1-europe-desktop-results.png'); await ctx.close(); }
  { const { ctx, page } = await open(browser, PHONE, EUROPE); await midFlight(page, 5); await shot(page, '2-europe-phone-playback.png'); await ctx.close(); }
  {
    const { ctx, page } = await open(browser, DESKTOP, WORLD);
    await results(page);
    await shot(page, '3-world-desktop-results.png');
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), page.click('#save-btn')]);
    await download.saveAs(OUT + '8-world-poster-portrait.png');
    console.log('wrote', OUT + '8-world-poster-portrait.png');
    await ctx.close();
  }
  { const { ctx, page } = await open(browser, TABLET, WORLD); await midFlight(page, 7); await shot(page, '4-world-tablet-playback.png'); await ctx.close(); }
  { const { ctx, page } = await open(browser, PHONE, WORLD); await results(page); await shot(page, '5-world-phone-results.png'); await ctx.close(); }
  { const { ctx, page } = await open(browser, DESKTOP, AMBIGUOUS); await results(page); await shot(page, '6-ambiguous-desktop-markers.png'); await ctx.close(); }
  {
    const { ctx, page } = await open(browser, PHONE, AMBIGUOUS);
    await results(page);
    await page.tap('#atlas-sentence button[data-alt="0"]');
    await sleep(1200); // the message is still up, the globe has redrawn
    await shot(page, '7-ambiguous-phone-after-tap.png');
    await ctx.close();
  }
  await browser.close();
  console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
} finally {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
  else server.kill();
}
