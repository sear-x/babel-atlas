const L = require('./lib.cjs');
const C = process.argv.slice(2);
(async () => {
  const b = await L.launch();
  for (const s of C) {
    const { ctx, page } = await L.open(b, 'desk', s);
    await page.waitForSelector('#skip-btn', { state: 'visible', timeout: 30000 }); await L.sleep(1500);
    await page.click('#skip-btn');
    await page.waitForFunction(() => !document.getElementById('atlas').hidden, null, { timeout: 30000 });
    await L.sleep(800);
    const r = await page.evaluate(() => ({ stats: document.getElementById('atlas-stats').innerText.replace(/\s+/g, ' '), n: document.querySelectorAll('#atlas-sentence button').length }));
    console.log(s, '=>', r.n, 'words |', r.stats);
    await ctx.close();
  }
  await b.close();
})();
