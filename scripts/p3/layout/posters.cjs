// Usage: node posters.cjs [sentenceIdx...]  -> shots/poster-s<i>-tall.png / -wide.png (by pressing Save image, both shapes)
const L = require('./lib.cjs'); const { SENT } = require('./layout-check.cjs');
(async () => {
  const idx = process.argv.slice(2).map(Number); const b = await L.launch();
  for (const i of (idx.length ? idx : [0, 1, 3])) {
    const { ctx, page } = await L.open(b, 'desk', SENT[i]);
    await page.waitForSelector('#skip-btn', { state: 'visible' }); await L.sleep(1500); await page.click('#skip-btn');
    await page.waitForFunction(() => !document.getElementById('atlas').hidden); await L.sleep(2500);
    for (const shape of ['tall', 'wide']) {
      await page.click(`#save-shape button[data-shape=${shape}]`);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.click('#save-btn')]);
      await dl.saveAs(L.shot(`poster-s${i}-${shape}.png`)); console.log(dl.suggestedFilename());
      await L.sleep(500);
    }
    await ctx.close();
  }
  await b.close();
})();
