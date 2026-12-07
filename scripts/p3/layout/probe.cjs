const L = require('./lib.cjs');
(async () => {
  const b = await L.launch();
  const { page } = await L.open(b, 'desk', 'The admiral drank coffee and tea with sugar on a sofa');
  for (let i = 0; i < 6; i++) {
    await L.sleep(2000);
    const st = await page.evaluate(() => ({ tl: !document.getElementById('timeline').hidden, atlas: !document.getElementById('atlas').hidden, year: document.getElementById('year-num').textContent, labels: document.querySelectorAll('.hop-label').length, intro: getComputedStyle(document.getElementById('intro')).opacity, body: document.body.className }));
    console.log(JSON.stringify(st));
  }
  await page.screenshot({ path: L.shot('probe.png') });
  await b.close();
})();
