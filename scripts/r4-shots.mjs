// Review round 4 evidence: screenshots (prefix r4-) at 1440×900 and 390×844 for
//   1. the landing (fresh load, and after going Back from a played sentence),
//   2. the atlas for globe-spanning sentences (kangaroo: unfolds to the flat map; admiral), mid-morph too,
//   4. an all-Germanic sentence (entry statistics, per-word inks, a hovered word),
//   5. a word card open (only its own labels stay).
// For every atlas shot it checks that each content word's end point has a visible label and that no two
// visible labels overlap. Usage: node scripts/r4-shots.mjs [baseUrl]
import { chromium } from '@playwright/test';
const base = process.argv[2] || 'http://localhost:5173/';
const OUT = 'docs/screens/';
const enc = (s) => '#s=' + encodeURIComponent(s).replace(/%20/g, '+');
const KANGAROO = 'A shy kangaroo ate chocolate and tomatoes in the kindergarten';
const ADMIRAL = 'The admiral drank coffee and tea with sugar on a sofa';
const SHOP = 'I went to the shop and bought some bread and milk';
const SIZES = { 1440: [1440, 900], 390: [390, 844] };
const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
let problems = 0;

async function check(page, name, expectAll = true) {
  const r = await page.evaluate(() => {
    const vis = [...document.querySelectorAll('.hop-label')].filter((e) => Number(e.style.opacity || 0) > 0.05);
    const rs = vis.map((e) => e.getBoundingClientRect());
    const W = innerWidth, H = innerHeight;
    let overlaps = 0, outside = 0;
    for (let i = 0; i < rs.length; i++) {
      const a = rs[i];
      if (a.left < 0 || a.top < 0 || a.right > W || a.bottom > H) outside++;
      for (let j = i + 1; j < rs.length; j++) {
        const b = rs[j];
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps++;
      }
    }
    // content words with a journey, grouped by the language they end in (one label per language)
    const d = window.__app?.director;
    const ends = new Set(d ? d.words.filter((w) => !w.isFunction && w.hops.length > 1).map((w) => { const h = w.hops[w.hops.length - 1]; return h.rel === 'root' ? 'English' : h.langName; }) : []);
    const text = vis.map((e) => e.textContent);
    const missing = [...ends].filter((l) => !text.some((t) => t.endsWith(l)));
    return { n: vis.length, overlaps, outside, missing, view: document.body.dataset.view || 'globe', text };
  });
  const bad = r.overlaps || r.outside || (expectAll && r.missing.length);
  if (bad) problems++;
  console.log(`${name}: ${r.view}, ${r.n} labels, overlaps ${r.overlaps}, off-screen ${r.outside}, end points without a label: ${r.missing.length ? r.missing.join(', ') : 'none'}${bad ? '  <-- PROBLEM' : ''}`);
}

async function toAtlas(page, s) {
  await page.goto(base + enc(s), { waitUntil: 'load' });
  await page.waitForSelector('body[data-phase="migrate"]', { timeout: 30000 });
  await page.click('#skip-btn');
  await page.waitForSelector('body[data-state="atlas"]');
}

for (const [sz, [w, h]] of Object.entries(SIZES)) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));

  // 1. landing: fresh, at 1 s
  await page.goto(base, { waitUntil: 'commit' });
  await page.waitForTimeout(1000);
  await page.screenshot({ path: `${OUT}r4-landing-1s-${sz}.png` });
  // ...and after Back from a played sentence
  await toAtlas(page, SHOP);
  await page.waitForTimeout(1500);
  await page.goBack();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}r4-landing-after-back-${sz}.png` });
  console.log(`r4-landing-after-back-${sz}: state ${await page.evaluate(() => document.body.dataset.state)}`);

  // 2. globe-spanning sentences
  await toAtlas(page, KANGAROO);
  await page.waitForTimeout(650);
  await page.screenshot({ path: `${OUT}r4-kangaroo-${sz}-unfolding.png` });
  await page.waitForTimeout(2600);
  await check(page, `r4-kangaroo-${sz}-atlas`);
  await page.screenshot({ path: `${OUT}r4-kangaroo-${sz}-atlas.png` });
  // 5. word card: chocolate
  await page.click('#atlas-sentence button[data-w="4"]');
  await page.waitForTimeout(2600);
  await check(page, `r4-kangaroo-${sz}-card-chocolate`, false);
  await page.screenshot({ path: `${OUT}r4-kangaroo-${sz}-card-chocolate.png` });
  await page.click('#wc-close');
  // the toggle back to the globe
  await page.click('#atlas-view button[data-view="globe"]');
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${OUT}r4-kangaroo-${sz}-toggled-globe.png` });
  console.log(`r4-kangaroo-${sz}-toggled-globe: view ${await page.evaluate(() => document.body.dataset.view)}`);

  await toAtlas(page, ADMIRAL);
  await page.waitForTimeout(3200);
  await check(page, `r4-admiral-${sz}-atlas`);
  await page.screenshot({ path: `${OUT}r4-admiral-${sz}-atlas.png` });

  // 4. all-Germanic sentence
  await toAtlas(page, SHOP);
  await page.waitForTimeout(3200);
  await check(page, `r4-shop-${sz}-atlas`);
  await page.screenshot({ path: `${OUT}r4-shop-${sz}-atlas.png` });
  console.log(`  entry line: ${await page.textContent('#atlas-entry')}`);
  await page.hover('#atlas-sentence button[data-w="8"]'); // bread
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}r4-shop-${sz}-hover-bread.png` });
  await page.click('#atlas-sentence button[data-w="8"]');
  await page.waitForTimeout(2600);
  await check(page, `r4-shop-${sz}-card-bread`, false);
  await page.screenshot({ path: `${OUT}r4-shop-${sz}-card-bread.png` });

  if (errors.length) { problems++; console.log('  console errors: ' + errors.join(' | ')); }
  await page.close();
}
await browser.close();
process.exit(problems ? 1 : 0);
