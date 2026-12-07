// Captures screenshots of the running site with Playwright's Chromium.
// Usage: node scripts/screens.mjs <baseUrl> <shotsName>
//   shotsName: globe | play | atlas | review | r2 | all
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] || 'http://localhost:5174/';
const which = process.argv[3] || 'globe';
mkdirSync('docs/screens', { recursive: true });

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const SENT = '#s=The+admiral+drank+coffee+and+tea+with+sugar+on+a+sofa';

const shots = {
  globe: [
    { name: 'step4-globe-1440', vp: DESKTOP, url: '?noplay&quality=high', wait: 3500 },
    { name: 'step4-globe-390', vp: PHONE, url: '?noplay&quality=high', wait: 3500, mobile: true },
  ],
  play: [
    { name: 'step5-play-early-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 7000 },
    { name: 'step5-play-mid-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 15000 },
    { name: 'step5-play-late-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 24000 },
  ],
  review: [
    { name: 'r1-phone-landing-390', vp: PHONE, url: '?noplay', wait: 3000, mobile: true },
    { name: 'r1-play-9s-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 9000 },
    { name: 'r1-play-15s-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 15000 },
    { name: 'r1-play-22s-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 22000 },
    { name: 'r1-atlas-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 4000, act: skip },
  ],
  // review round 2: mid-flight and atlas at three window sizes
  r2: [
    ...[[{ width: 800, height: 600 }, '800'], [DESKTOP, '1440'], [PHONE, '390']].flatMap(([vp, tag]) => [
      { name: `r2-flight-5s-${tag}`, vp, url: '?quality=high' + SENT, wait: 5000, mobile: tag === '390' },
      { name: `r2-flight-12s-${tag}`, vp, url: '?quality=high' + SENT, wait: 12000, mobile: tag === '390' },
      { name: `r2-atlas-${tag}`, vp, url: '?quality=high' + SENT, wait: 4000, act: skip, mobile: tag === '390' },
    ]),
    { name: 'r2-wordcard-800', vp: { width: 800, height: 600 }, url: '?quality=high' + SENT, wait: 4000, act: async (p) => { await skip(p); await p.click('#atlas-sentence button[data-w="4"]'); await p.waitForTimeout(2500); } },
  ],
  atlas: [
    { name: 'step6-landing-1440', vp: DESKTOP, url: '?noplay&quality=high', wait: 3000 },
    { name: 'step6-atlas-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 4000, act: skip },
    { name: 'step6-wordcard-1440', vp: DESKTOP, url: '?quality=high' + SENT, wait: 4000, act: async (p) => { await skip(p); await p.click('#atlas-sentence button[data-w="2"]'); await p.waitForTimeout(2500); } },
  ],
};
async function skip(page) {
  await page.click('#skip-btn');
  await page.waitForTimeout(3000);
}
const list = which === 'all' ? Object.values(shots).flat() : shots[which];

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let failures = 0;
for (const s of list) {
  const ctx = await browser.newContext({ viewport: s.vp, deviceScaleFactor: s.mobile ? 2 : 1, isMobile: !!s.mobile, hasTouch: !!s.mobile });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + s.url, { waitUntil: 'load' });
  await page.waitForTimeout(s.wait);
  if (s.act) await s.act(page);
  await page.screenshot({ path: `docs/screens/${s.name}.png` });
  const renderer = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2');
    const d = c && c.getExtension('WEBGL_debug_renderer_info');
    return d ? c.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'n/a';
  });
  console.log(`${s.name}: saved (${s.vp.width}x${s.vp.height}); GPU: ${renderer}; console errors: ${errors.length}`);
  for (const e of errors) console.log('   error: ' + e);
  failures += errors.length;
  await ctx.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
