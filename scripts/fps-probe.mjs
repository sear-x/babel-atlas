// Frame rate of the flight at a given size and quality (item G evidence).
// Usage: node scripts/fps-probe.mjs http://localhost:5173/ [width] [height] [quality]
// Counts real animation frames for 6 s mid-flight (Chromium with the GPU on, like the screenshots).
import { chromium } from '@playwright/test';
const [base = 'http://localhost:5173/', w = '1440', h = '900', q = 'high'] = process.argv.slice(2);
const SENT = {
  europe: 'I went to the shop and bought some bread and milk',
  world: 'The admiral drank coffee and tea with sugar on a sofa',
};
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
for (const [name, s] of Object.entries(SENT)) {
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  await page.goto(`${base}?quality=${q}#s=${encodeURIComponent(s).replace(/%20/g, '+')}`);
  await page.waitForSelector('body[data-phase="migrate"]', { timeout: 20000 });
  await page.waitForTimeout(1500);
  const r = await page.evaluate(
    () =>
      new Promise((res) => {
        const times = [];
        const t0 = performance.now();
        const tick = (t) => {
          times.push(t);
          if (t - t0 < 6000) requestAnimationFrame(tick);
          else {
            const gaps = times.slice(1).map((x, i) => x - times[i]).sort((a, b) => a - b);
            res({ fps: (times.length - 1) / ((times[times.length - 1] - times[0]) / 1000), p95: gaps[Math.floor(gaps.length * 0.95)], tier: [...document.body.classList].find((c) => c.startsWith('tier-')) });
          }
        };
        requestAnimationFrame(tick);
      }),
  );
  console.log(`${name} ${w}x${h} quality=${q} (${r.tier}): ${r.fps.toFixed(1)} fps, 95th-percentile frame ${r.p95.toFixed(1)} ms`);
  await page.close();
}
await browser.close();
