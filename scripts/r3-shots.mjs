// Review round 3 evidence: the two everyday sentences (and one far-travelled one) at 1440×900 and
// 390×844 — mid-flight and atlas — plus a word card open and the landing screen.
// Also reports, for every screenshot, any overlapping labels and the camera distance.
// Usage: node scripts/r3-shots.mjs [baseUrl] [only-prefix]
import { chromium } from '@playwright/test';
const base = process.argv[2] || 'http://localhost:5173/';
const only = process.argv[3] || '';
const OUT = 'docs/screens/';
const enc = (s) => '#s=' + encodeURIComponent(s).replace(/%20/g, '+');
const SENT = {
  shop: 'I went to the shop and bought some bread and milk',
  friends: 'She was happy to see her old friends again',
  admiral: 'The admiral drank coffee and tea with sugar on a sofa',
};
const SIZES = { 1440: [1440, 900], 390: [390, 844] };
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let problems = 0;

async function overlaps(page) {
  return page.evaluate(() => {
    const els = [...document.querySelectorAll('.hop-label')].filter((e) => Number(e.style.opacity || 0) > 0.05);
    const rs = els.map((e) => [e.textContent, e.getBoundingClientRect()]);
    const out = [];
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i][1], b = rs[j][1];
      const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ox > 1 && oy > 1) out.push(`${rs[i][0]} × ${rs[j][0]}`);
    }
    return { n: rs.length, out };
  });
}
async function shot(page, name) {
  const o = await overlaps(page);
  const dist = await page.evaluate(() => window.__app?.rig?.dist?.toFixed(2));
  await page.screenshot({ path: OUT + name + '.png' });
  console.log(`${name}: ${o.n} labels, overlaps ${o.out.length}${o.out.length ? ' → ' + o.out.join(' | ') : ''}, camera ${dist}`);
  if (o.out.length) problems++;
}

for (const [key, s] of Object.entries(SENT)) {
  for (const [sz, [w, h]] of Object.entries(SIZES)) {
    const name = `r3-${key}-${sz}`;
    if (only && !name.startsWith(only)) continue;
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + enc(s), { waitUntil: 'load' });
    await page.waitForSelector('body[data-phase="migrate"]', { timeout: 20000 });
    await page.waitForTimeout(3500);
    await shot(page, `${name}-flight-a`);
    await page.waitForTimeout(3000);
    await shot(page, `${name}-flight-b`);
    await page.waitForSelector('body[data-state="atlas"]', { timeout: 30000 });
    await page.waitForTimeout(2600);
    await shot(page, `${name}-atlas`);
    if (key === 'admiral' || (key === 'shop' && sz === '1440')) {
      await page.click('#atlas-sentence button[data-w="' + 3 + '"]');
      await page.waitForTimeout(2600);
      await shot(page, `${name}-wordcard`);
    }
    if (errors.length) { problems++; console.log('  console errors: ' + errors.join(' | ')); }
    await page.close();
  }
}
if (!only || 'r3-landing'.startsWith(only)) {
  for (const [sz, [w, h]] of Object.entries(SIZES)) {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${OUT}r3-landing-${sz}.png` });
    console.log(`r3-landing-${sz}: state ${await page.evaluate(() => document.body.dataset.state)}`);
    await page.close();
  }
}
await browser.close();
process.exit(problems ? 1 : 0);
