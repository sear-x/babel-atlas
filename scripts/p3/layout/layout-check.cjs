// Usage: node layout-check.cjs <desk|tab|phone> [sentenceIndex ...]   (default all 8)
// Samples playback every 500 ms, then the results view (globe) and the results view (flat map).
// Writes ../layout-<size>.json and screenshots in ../shots. Counts are UNIQUE collisions over the run (+ worst single frame).
const L = require('./lib.cjs'); const M = require('./measure.cjs'); const fs = require('fs');
const SENT = [
  'The admiral drank coffee and tea with sugar on a sofa',
  'A shy kangaroo ate chocolate and tomatoes in the kindergarten',
  'I went to the shop and bought some bread and milk',
  'The tycoon sang karaoke after the tsunami with tea and ketchup',
  'The sultan sipped syrup and coffee in an alcove',
  'The shaman wore pajamas and ate yogurt in the bungalow',
  'My mother loves her daughter and her father',
  'The guru played a guitar near the cobra and the zebra',
];
module.exports.SENT = SENT;
if (require.main === module) (async () => {
  const size = process.argv[2]; const idx = process.argv.slice(3).map(Number); const list = idx.length ? idx : SENT.map((_, i) => i);
  const b = await L.launch(); const res = [];
  for (const i of list) {
    const { ctx, page } = await L.open(b, size, SENT[i]);
    const keys = { ll: new Set(), lh: new Set(), lt: new Set(), lp: new Set(), lb: new Set(), out: new Set() };
    const worst = { ll: 0, lh: 0, lt: 0, lp: 0, lb: 0, out: 0 };
    const phases = {};
    const add = (ph, m) => {
      const c = M.COUNT(m); phases[ph] = phases[ph] || { ll: new Set(), lh: new Set(), lt: new Set(), lp: new Set(), lb: new Set(), out: new Set(), maxLabels: 0 };
      for (const k of Object.keys(keys)) { c[k].forEach(x => { keys[k].add(x); phases[ph][k].add(x); }); worst[k] = Math.max(worst[k], c[k].length); }
      phases[ph].maxLabels = Math.max(phases[ph].maxLabels, m.labels.length);
    };
    const t0 = Date.now(); let n = 0, shotMid = false, atlas = false, lastMid = null;
    while (Date.now() - t0 < 150000) {
      await L.sleep(500);
      const m = await page.evaluate(M.MEASURE);
      if (m.atlasOn) { atlas = true; break; }
      if (m.state === 'intro') continue;
      add('play', m); n++; lastMid = m;
      if (!shotMid && Date.now() - t0 > 14000) { shotMid = true; await page.screenshot({ path: L.shot(`play-${size}-s${i}.png`) }); }
    }
    const info = { sentence: SENT[i], size, playSamples: n, reachedAtlas: atlas };
    if (atlas) {
      await L.sleep(2500);
      for (let k = 0; k < 3; k++) { add('results-globe', await page.evaluate(M.MEASURE)); await L.sleep(400); }
      const m0 = await page.evaluate(M.MEASURE); info.autoView = m0.view;
      await page.screenshot({ path: L.shot(`atlas-${m0.view}-${size}-s${i}.png`) });
      const other = m0.view === 'flat' ? 'globe' : 'flat';
      await page.click(`#atlas-view button[data-view=${other}]`).catch(() => {}); await L.sleep(3000);
      for (let k = 0; k < 3; k++) { const m = await page.evaluate(M.MEASURE); add('results-' + m.view, m); await L.sleep(400); }
      await page.screenshot({ path: L.shot(`atlas-${other}-${size}-s${i}.png`) });
    }
    const ser = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v instanceof Set ? [...v] : v]));
    info.total = ser(keys); info.worstFrame = worst; info.phases = Object.fromEntries(Object.entries(phases).map(([k, v]) => [k, ser(v)]));
    res.push(info); await ctx.close();
    console.log(size, i, 'play', n, 'll', keys.ll.size, 'lh', keys.lh.size, 'lt', keys.lt.size, 'lp', keys.lp.size, 'lb', keys.lb.size, 'out', keys.out.size);
  }
  fs.writeFileSync(`${L.ROOT}/layout-${size}.json`, JSON.stringify(res, null, 1));
  await b.close();
})();
