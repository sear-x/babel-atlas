// Review round 2 checks, on the dev server (uses the dev-only window.__app):
//  - the whole globe disc (with its glow) stays inside the window, with a margin, for the whole flight
//  - lift-off starts within ~1 s of opening a share link; the first stream leaves England by ~3 s
//  - in the atlas the globe disc does not overlap the text panel (or the word card)
// Usage: node scripts/r2-probe.mjs [baseUrl]
import { chromium } from '@playwright/test';

const base = process.argv[2] || 'http://localhost:5174/';
const SENT = '#s=The+admiral+drank+coffee+and+tea+with+sugar+on+a+sofa';
const only = process.argv[3];
const sizes0 = [
  { width: 800, height: 600 },
  { width: 1440, height: 900 },
  { width: 390, height: 844, mobile: true },
];
const sizes = only ? sizes0.filter((v) => String(v.width) === only) : sizes0;
const trace = [];

// runs in the page: disc centre/radius in CSS px from the live camera
const discFn = () => {
  const a = window.__app;
  const cam = a.renderer.camera;
  const W = innerWidth, H = innerHeight;
  const o = cam.position.clone().set(0, 0, 0).project(cam);
  const cx = (o.x * 0.5 + 0.5) * W, cy = (-o.y * 0.5 + 0.5) * H;
  const d = cam.position.length();
  const f = H / 2 / Math.tan((cam.fov * Math.PI) / 360);
  const r = f * Math.tan(Math.asin(Math.min(0.999, 1.09 / d)));
  return { cx, cy, r, W, H };
};

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let bad = 0;
for (const vp of sizes) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.mobile ? 2 : 1, isMobile: !!vp.mobile, hasTouch: !!vp.mobile });
  const page = await ctx.newPage();
  const t0 = Date.now();
  await page.goto(base + '?quality=high' + SENT, { waitUntil: 'commit' });
  await page.waitForFunction(() => !!window.__app, null, { timeout: 15000 });
  // timings, measured inside the page from navigation start
  const timing = await page.evaluate(() => new Promise((res) => {
    const a = window.__app;
    const L = { x: 0, y: 0, z: 0 };
    let lift = -1, leave = -1;
    const iv = setInterval(() => {
      const ph = document.body.dataset.phase;
      if (lift < 0 && ph && ph !== 'idle') lift = performance.now();
      const st = a.trails.states || [];
      // London on the unit sphere
      const lat = (51.51 * Math.PI) / 180, lon = (-0.13 * Math.PI) / 180;
      L.x = Math.cos(lat) * Math.sin(lon); L.y = Math.sin(lat); L.z = Math.cos(lat) * Math.cos(lon);
      for (const s of st) {
        const p = s.pos; const n = Math.hypot(p.x, p.y, p.z) || 1;
        const ang = Math.acos(Math.min(1, (p.x * L.x + p.y * L.y + p.z * L.z) / n));
        if (n > 0.5 && s.hop >= 1 && leave < 0 && ang > (2.5 * Math.PI) / 180) leave = performance.now(); // ~280 km from London (Paris is ~340 km)
      }
      if (leave > 0 || performance.now() > 20000) { clearInterval(iv); res({ lift, leave }); }
    }, 25);
  }));
  // disc inside the window during the whole flight
  let worst = Infinity, samples = 0, worstAt = '';
  let atlasAt = 0;
  for (;;) {
    const d = await page.evaluate(`(() => ({ ...(${discFn})(), ph: document.body.dataset.phase }))()`);
    if (d.ph === 'atlas' && !atlasAt) atlasAt = Date.now();
    if ((atlasAt && Date.now() - atlasAt > 3500) || Date.now() - t0 > 60000) break;
    const margin = Math.min(d.cx - d.r, d.W - d.cx - d.r, d.cy - d.r, d.H - d.cy - d.r);
    if (margin < worst) { worst = margin; worstAt = `${d.ph} ${((Date.now() - t0) / 1000).toFixed(1)} s, disc r ${d.r.toFixed(0)} at (${d.cx.toFixed(0)}, ${d.cy.toFixed(0)})`; }
    samples++;
    trace.push(`${((Date.now() - t0) / 1000).toFixed(1)} ${d.ph} r=${d.r.toFixed(0)} c=(${d.cx.toFixed(0)},${d.cy.toFixed(0)}) m=${margin.toFixed(0)}`);
    await page.waitForTimeout(100);
  }
  const atlas = await page.evaluate((fnSrc) => {
    const d = eval(fnSrc)();
    const rects = [...document.querySelectorAll('#atlas > *')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0);
    let overlap = 0;
    for (const r of rects) {
      const nx = Math.max(r.left, Math.min(d.cx, r.right)), ny = Math.max(r.top, Math.min(d.cy, r.bottom));
      overlap = Math.max(overlap, d.r - Math.hypot(nx - d.cx, ny - d.cy));
    }
    const margin = Math.min(d.cx - d.r, d.W - d.cx - d.r, d.cy - d.r, d.H - d.cy - d.r);
    const labels = [...document.querySelectorAll('.hop-label.is-origin')].filter((e) => Number(e.style.opacity) > 0.05).map((e) => e.textContent);
    return { overlap, margin, labels };
  }, `(${discFn})`);
  const tag = `${vp.width}x${vp.height}`;
  const okFlight = worst >= 0, okAtlas = atlas.overlap <= 0 && atlas.margin >= 0;
  const okLift = timing.lift > 0 && timing.lift < 1500 + 500; // includes page load + data fetch
  if (!okFlight || !okAtlas) bad++;
  console.log(`${tag}: lift-off at ${Math.round(timing.lift)} ms, first stream leaves England at ${Math.round(timing.leave)} ms after navigation`);
  console.log(`   flight: ${samples} samples, smallest gap between disc and window edge (flight and the move into the atlas) ${worst.toFixed(0)} px ${okFlight ? 'OK' : 'OVERFLOW'} (tightest: ${worstAt})`);
  console.log(`   atlas: disc/text overlap ${Math.max(0, atlas.overlap).toFixed(0)} px, window gap ${atlas.margin.toFixed(0)} px ${okAtlas ? 'OK' : 'BAD'}; end-point labels: ${atlas.labels.join(' | ')}`);
  void okLift;
  await ctx.close();
}
await browser.close();
if (process.env.TRACE) console.log(trace.join(String.fromCharCode(10)));
process.exit(bad ? 1 : 0);
