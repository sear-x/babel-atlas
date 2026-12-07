// Checks that the flight keeps wall-clock pace when the browser gives the page few animation frames
// (for example a throttled or background browser pane). requestAnimationFrame is slowed to FPS frames
// per second before the app starts; then the share link is played and timed.
// Usage: node scripts/lowfps-probe.mjs [baseUrl] [fps]   (default http://localhost:5173/, 4 fps)
import { chromium } from '@playwright/test';

const base = process.argv[2] || 'http://localhost:5173/';
const FPS = Number(process.argv[3] || 4);
const LINK = '#s=The+admiral+drank+coffee+and+tea+with+sugar+on+a+sofa';

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
async function run(fps) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  if (fps < 60) {
    await page.addInitScript((gap) => {
      const raf = window.requestAnimationFrame.bind(window);
      // like a throttled browser: only some frames are delivered, and every callback waiting gets that frame
      let next = 0;
      let open = -1;
      window.requestAnimationFrame = (cb) =>
        raf(function tick(t) {
          if (t !== open) {
            if (t < next) return raf(tick);
            open = t;
            next = t + gap;
          }
          cb(t);
        });
    }, 1000 / fps);
  }
  const t0 = Date.now();
  await page.goto(base + LINK, { waitUntil: 'load' });
  const marks = {};
  let frames = 0;
  for (let i = 0; i < 900; i++) {
    const s = await page.evaluate(() => ({ phase: document.body.dataset.phase, year: document.getElementById('year-num')?.textContent, era: document.getElementById('year-era')?.textContent }));
    const t = Date.now() - t0;
    if (s.phase === 'lift' && !marks.lift) marks.lift = t;
    if (s.phase === 'migrate' && !marks.migrate) marks.migrate = t;
    if (s.year && s.year !== '2026' && !marks.year) marks.year = `${t} (${s.year} ${s.era})`;
    if (t >= 10000 && !marks.at10) marks.at10 = `${s.year} ${s.era}`;
    if (s.phase === 'atlas') { marks.atlas = t; break; }
    if (t > 90000) { marks.atlas = 'not reached in 90 s'; break; }
    await page.waitForTimeout(50);
    frames++;
  }
  console.log(`${fps >= 60 ? 'normal' : fps + ' fps'}: lift-off ${marks.lift} ms, migration starts ${marks.migrate} ms, year counter first moves ${marks.year} ms, year shown at 10 s: ${marks.at10}, atlas ${marks.atlas} ms`);
  await page.close();
}
await run(60);
await run(FPS);
await browser.close();
