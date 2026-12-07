// Usage: node facts.cjs <desk|tab|phone>   -> ../facts-<size>.json + screenshots
// Word card opacity, left-column gap, stats wrap before/after card, timeline ticks, legend vs About, text styles < 11px.
const L = require('./lib.cjs'); const fs = require('fs');
const size = process.argv[2];
const SMALL = () => {
  const out = new Map();
  const path = el => { const p = []; for (let e = el; e && e !== document.body && p.length < 4; e = e.parentElement) p.unshift(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '')); return p.join(' > '); };
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) {
    const t = n.textContent.trim(); if (!t) continue;
    const el = n.parentElement; const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect(); if (!r.width && !r.height) continue;
    // skip hidden-by-ancestor
    let hidden = false; let eff = 1;
    for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e); eff *= parseFloat(c.opacity); if (e.hidden || c.display === 'none') hidden = true; }
    if (hidden || eff < 0.05) continue;
    const fsz = parseFloat(cs.fontSize);
    if (fsz >= 11) continue;
    const key = `${el.tagName.toLowerCase()}.${[...el.classList].join('.')}|${fsz}|${cs.color}|${eff.toFixed(2)}|${cs.textTransform}`;
    if (!out.has(key)) out.set(key, { sel: path(el), size: fsz, color: cs.color, opacity: +eff.toFixed(2), upper: cs.textTransform, sample: t.slice(0, 40), n: 0 });
    out.get(key).n++;
  }
  return [...out.values()];
};
(async () => {
  const b = await L.launch(); const F = { size };
  // 1. landing + about small text
  let { ctx, page } = await L.open(b, size, null);
  await L.sleep(3000);
  F.smallLanding = await page.evaluate(SMALL);
  await page.screenshot({ path: L.shot(`landing-${size}.png`) });
  await page.click('#about-btn'); await L.sleep(500);
  F.smallAbout = await page.evaluate(SMALL);
  F.aboutLines = await page.evaluate(() => [...document.querySelectorAll('#about li')].map(l => l.innerText).slice(0, 5));
  await page.screenshot({ path: L.shot(`about-${size}.png`) });
  await ctx.close();

  // 2. playback + atlas
  ({ ctx, page } = await L.open(b, size, 'The admiral drank coffee and tea with sugar on a sofa'));
  await page.waitForSelector('#skip-btn', { state: 'visible' }); await L.sleep(9000);
  F.smallPlay = await page.evaluate(SMALL);
  F.ticks = await page.evaluate(() => [...document.querySelectorAll('#ticks i')].map(i => ({ t: i.textContent, hidden: getComputedStyle(i).color })));
  F.yearAt = await page.evaluate(() => document.getElementById('year-num').textContent + ' ' + document.getElementById('year-era').textContent);
  await page.click('#skip-btn'); await page.waitForFunction(() => !document.getElementById('atlas').hidden); await L.sleep(2500);
  F.smallAtlas = await page.evaluate(SMALL);
  const R = id => page.evaluate(id => { const e = document.querySelector(id); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), b: Math.round(r.bottom) }; }, id);
  F.rects = { atlas: await R('#atlas'), sentence: await R('#atlas-sentence'), stats: await R('#atlas-stats'), entry: await R('#atlas-entry'), legend: await R('#atlas-legend'), view: await R('#atlas-view'), actions: await R('.atlas__actions'), credit: await R('.atlas__credit') };
  const r = F.rects; const lastTop = r.entry ? r.entry : r.stats; F.gapStatsToLegend = r.legend.y - lastTop.b; F.gapSentenceToStats = r.stats.y - r.sentence.b;
  F.statsText = await page.evaluate(() => document.getElementById('atlas-stats').innerText.replace(/\s+/g, ' '));
  F.legendText = await page.evaluate(() => document.getElementById('atlas-legend').innerText.replace(/\s+/g, ' '));
  F.viewport = await page.evaluate(() => [innerWidth, innerHeight]);
  F.docOverflow = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  await page.screenshot({ path: L.shot(`facts-atlas-${size}.png`) });
  // stats rows (wrap test)
  const rows = () => page.evaluate(() => { const items = [...document.querySelectorAll('#atlas-stats .st')]; const tops = items.map(i => Math.round(i.getBoundingClientRect().top)); const lines = [...new Set(tops)].map(t => tops.filter(x => x === t).length); return { tops, perLine: lines, w: Math.round(document.getElementById('atlas-stats').getBoundingClientRect().width), atlasW: Math.round(document.getElementById('atlas').getBoundingClientRect().width) }; });
  F.statsBefore = await rows();
  // 3. word card
  const btn = await page.$('#atlas-sentence button[data-w="1"]');
  await btn.click(); await L.sleep(2200);
  F.statsOpen = await rows();
  F.card = await page.evaluate(() => { const e = document.getElementById('wordcard'); const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return { bg: cs.backgroundColor, backdrop: cs.backdropFilter || cs.webkitBackdropFilter, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, border: cs.borderTopColor, z: cs.zIndex }; });
  F.smallCard = await page.evaluate(SMALL);
  await page.screenshot({ path: L.shot(`facts-card-${size}.png`) });
  await page.click('#wc-close'); await L.sleep(2500);
  F.statsAfterClose = await rows();
  await page.screenshot({ path: L.shot(`facts-cardclosed-${size}.png`) });
  F.atlasText = await page.evaluate(() => 0);
  await ctx.close();

  // 4. many-family sentence, stats wrap
  ({ ctx, page } = await L.open(b, size, 'The cat drank tea and coffee with sugar on the old mat today'));
  await page.waitForSelector('#skip-btn', { state: 'visible' }); await L.sleep(2000); await page.click('#skip-btn');
  await page.waitForFunction(() => !document.getElementById('atlas').hidden); await L.sleep(2500);
  F.m_statsBefore = await rows(); F.m_text = await page.evaluate(() => document.getElementById('atlas-stats').innerText.replace(/\s+/g, ' '));
  await (await page.$('#atlas-sentence button[data-w="2"]')).click(); await L.sleep(2200); F.m_statsOpen = await rows();
  await page.screenshot({ path: L.shot(`facts-multi-open-${size}.png`) });
  await page.click('#wc-close'); await L.sleep(2500); F.m_statsAfterClose = await rows();
  await page.screenshot({ path: L.shot(`facts-multi-closed-${size}.png`) });
  await ctx.close();
  fs.writeFileSync(`${L.ROOT}/facts-${size}.json`, JSON.stringify(F, null, 1));
  await b.close();
})();
