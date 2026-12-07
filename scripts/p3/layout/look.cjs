// Usage: node scripts/p3/layout/look.cjs "<sentence>" [desk tab phone] -> docs/screens/p3/shots/look-<size>-<view>.png
// Quick look at the results view (the globe) of one sentence in the standalone file.
const L = require('./lib.cjs');
(async () => {
  const sentence = process.argv[2] || 'The tycoon sang karaoke after the tsunami with tea and ketchup';
  const sizes = process.argv.slice(3).length ? process.argv.slice(3) : ['desk', 'tab', 'phone'];
  const b = await L.launch();
  for (const size of sizes) {
    const { ctx, page } = await L.open(b, size, sentence);
    await page.waitForSelector('#skip-btn', { state: 'visible' }); await L.sleep(1500); await page.click('#skip-btn');
    await page.waitForFunction(() => !document.getElementById('atlas').hidden); await L.sleep(2500);
    await page.screenshot({ path: L.shot(`look-${size}-globe.png`) });
    await ctx.close();
  }
  await b.close();
})();
