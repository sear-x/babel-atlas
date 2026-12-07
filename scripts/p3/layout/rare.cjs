// Usage: node rare.cjs <size> word...   -> label crop, word card crop, posters (tall+wide) per word; ../rare-<size>.json
const L = require('./lib.cjs'); const fs = require('fs');
const size = process.argv[2]; const words = process.argv.slice(3);
const RARE = /[\u{10000}-\u{1FFFF}]/u;
const findHop = w => { const f = require('path').join(L.REPO, 'public', 'data', 'words', `${w[0]}.json`); const j = JSON.parse(fs.readFileSync(f, 'utf8')); const e = j[w]; return (e || []).filter(h => RARE.test(h[1])).map(h => ({ lang: h[0], form: h[1], tr: h[5] || null })); };
(async () => {
  const b = await L.launch(); const out = [];
  for (const w of words) {
    const rec = { word: w, rareHops: findHop(w) };
    const { ctx, page } = await L.open(b, size, w);
    let labelTxt = null, t0 = Date.now(), grabbed = 0;
    while (Date.now() - t0 < 60000) {
      await L.sleep(350);
      if (await page.evaluate(() => !document.getElementById('atlas').hidden)) break;
      const hit = await page.evaluate((rare) => {
        const re = new RegExp(rare, 'u'); const els = [...document.querySelectorAll('.hop-label')].filter(e => parseFloat(e.style.opacity || 0) > 0.8);
        return els.map((e, i) => ({ i, t: e.textContent.replace(/\s+/g, ' ').trim(), rare: re.test(e.textContent) }));
      }, RARE.source);
      const m = hit.find(h => h.rare || (rec.rareHops[0] && rec.rareHops[0].tr && h.t.includes(rec.rareHops[0].tr)));
      if (m && grabbed < 1) {
        grabbed++; labelTxt = m.t;
        const els = await page.$$('.hop-label'); const vis = [];
        for (const e of els) if (parseFloat(await e.evaluate(n => n.style.opacity || 0)) > 0.8 && (await e.evaluate(n => n.textContent.replace(/\s+/g, ' ').trim())) === m.t) vis.push(e);
        if (vis[0]) { const bb = await vis[0].boundingBox(); await page.screenshot({ path: L.shot(`rare-${size}-${w}-label.png`), clip: { x: Math.max(0, bb.x - 80), y: Math.max(0, bb.y - 50), width: Math.min(560, 1440 - bb.x + 80), height: bb.height + 100 } }); }
        await page.screenshot({ path: L.shot(`rare-${size}-${w}-play.png`) });
      }
    }
    rec.labelText = labelTxt;
    await page.waitForFunction(() => !document.getElementById('atlas').hidden, null, { timeout: 60000 }).catch(async () => { await page.click('#skip-btn'); });
    await L.sleep(2500);
    // label seen in the results view too
    rec.atlasLabels = await page.evaluate(() => [...document.querySelectorAll('.hop-label')].filter(e => parseFloat(e.style.opacity || 0) > 0.5).map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    await page.screenshot({ path: L.shot(`rare-${size}-${w}-atlas.png`) });
    const btn = await page.$('#atlas-sentence button[data-w]'); await btn.click(); await L.sleep(2200);
    rec.card = await page.evaluate(() => [...document.querySelectorAll('#wc-chain li')].map(li => li.innerText.replace(/\s+/g, ' ').trim()));
    const card = await page.$('#wordcard'); await card.screenshot({ path: L.shot(`rare-${size}-${w}-card.png`) });
    await page.click('#wc-close'); await L.sleep(800);
    for (const shape of ['tall', 'wide']) {
      await page.click(`#save-shape button[data-shape=${shape}]`);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.click('#save-btn')]).catch(() => [null]);
      if (dl) { await dl.saveAs(L.shot(`poster-${size}-${w}-${shape}.png`)); rec['poster_' + shape] = dl.suggestedFilename(); } else rec['poster_' + shape] = 'no download';
      await L.sleep(500);
    }
    out.push(rec); console.log(JSON.stringify(rec).slice(0, 600)); await ctx.close();
  }
  fs.writeFileSync(`${L.ROOT}/rare-${size}-${words.join('_').slice(0, 40)}.json`, JSON.stringify(out, null, 1));
  await b.close();
})();
