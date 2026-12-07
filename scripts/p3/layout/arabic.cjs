// Usage: node arabic.cjs  -> zoomed crops (2x) of labels containing Arabic script in the results view (admiral + sultan sentences), globe and flat
const L = require('./lib.cjs'); const { SENT } = require('./layout-check.cjs');
(async () => {
  const b = await L.launch();
  for (const i of [0, 4]) for (const view of ['globe', 'flat']) {
    const { ctx, page } = await L.open(b, 'desk', SENT[i], { dsf: 2 });
    await page.waitForSelector('#skip-btn', { state: 'visible' }); await L.sleep(1500); await page.click('#skip-btn');
    await page.waitForFunction(() => !document.getElementById('atlas').hidden); await L.sleep(2500);
    if ((await page.evaluate(() => document.body.dataset.view || 'globe')) !== view) { await page.click(`#atlas-view button[data-view=${view}]`); await L.sleep(3200); }
    const r = await page.evaluate(() => { for (const e of document.querySelectorAll('.hop-label')) { if (parseFloat(e.style.opacity || 0) > 0.8 && /[؀-ۿ]/.test(e.textContent)) { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, t: e.textContent }; } } return null; });
    if (r) { await page.screenshot({ path: L.shot(`arabic-s${i}-${view}.png`), clip: { x: Math.max(0, r.x - 90), y: Math.max(0, r.y - 50), width: r.w + 180, height: r.h + 100 } }); console.log(i, view, JSON.stringify(r)); } else console.log(i, view, 'no arabic label');
    await ctx.close();
  }
  await b.close();
})();
