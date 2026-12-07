// Samples every flight label on screen during the flight and counts how many are partly faded.
// Labels should be fully opaque for their whole life and fade only briefly at the start and the end.
// Usage: node scripts/label-contrast-probe.mjs [baseUrl]
import { chromium } from '@playwright/test';
const base = process.argv[2] || 'http://localhost:5173/';
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.goto(base + '#s=The+admiral+drank+coffee+and+tea+with+sugar+on+a+sofa', { waitUntil: 'load' });
await page.waitForSelector('body[data-phase="migrate"]', { timeout: 20000 });
let shown = 0, faded = 0, low = 0;
const lowSeen = new Map();
while ((await page.evaluate(() => document.body.dataset.phase)) === 'migrate') {
  const ops = await page.evaluate(() => [...document.querySelectorAll('.hop-label:not(.is-origin)')].map((e) => [e.textContent, Number(e.style.opacity || 0)]).filter(([, o]) => o > 0.02));
  for (const [t, o] of ops) {
    shown++;
    if (o < 0.95) faded++;
    if (o < 0.5) { low++; lowSeen.set(t, (lowSeen.get(t) || 0) + 1); }
  }
  await page.waitForTimeout(100);
}
console.log(`label samples on screen: ${shown}; partly faded (<95%): ${faded} (${((faded / shown) * 100).toFixed(1)}%); under 50%: ${low} (${((low / shown) * 100).toFixed(1)}%)`);
console.log('labels seen under 50% (samples):', [...lowSeen].slice(0, 8).map(([t, n]) => `${t} ×${n}`).join(' | '));
await browser.close();
