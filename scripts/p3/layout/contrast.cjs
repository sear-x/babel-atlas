// Usage: node contrast.cjs <size> [sentenceIdx...]  -> ../contrast-<size>.json
// For each visible label in the results view: contrast of each text part (form, language, date) against the pixels actually behind it.
// "raw" = the map with labels hidden; "backed" = with labels shown, pixels that are not text (dark or label backing included).
const L = require('./lib.cjs'); const fs = require('fs'); const { SENT } = require('./layout-check.cjs');
const size = process.argv[2]; const idx = process.argv.slice(3).map(Number);
const lum = (r, g, b) => { const f = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const parseRgba = s => { const m = s.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
(async () => {
  const b = await L.launch(); const out = [];
  for (const i of (idx.length ? idx : [0, 3, 4, 5, 7])) for (const view of ['globe', 'flat']) {
    const { ctx, page } = await L.open(b, size, SENT[i]);
    await page.waitForSelector('#skip-btn', { state: 'visible' }); await L.sleep(1500); await page.click('#skip-btn');
    await page.waitForFunction(() => !document.getElementById('atlas').hidden); await L.sleep(2500);
    if ((await page.evaluate(() => document.body.dataset.view || 'globe')) !== view) { await page.click(`#atlas-view button[data-view=${view}]`); await L.sleep(3200); }
    const parts = await page.evaluate(() => {
      const res = [];
      for (const el of document.querySelectorAll('.hop-label')) {
        if (parseFloat(el.style.opacity || 1) < 0.9) continue;
        const lab = el.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);
        { const cs0 = getComputedStyle(el); for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(n); const r = rg.getBoundingClientRect(); if (r.width > 3) res.push({ lab, kind: 'lang(text)', x: r.left, y: r.top, w: r.width, h: r.height, color: cs0.color, size: parseFloat(cs0.fontSize), op: parseFloat(el.style.opacity || 1) }); } }
        const sel = [['form', 'b'], ['lang', 'em'], ['date', 'span:not(.form-native)'], ['gloss', 'q']];
        for (const [kind, s] of sel) for (const p of el.querySelectorAll(s)) {
          const r = p.getBoundingClientRect(); if (r.width < 3 || r.height < 3) continue; const cs = getComputedStyle(p);
          res.push({ lab, kind, x: r.left, y: r.top, w: r.width, h: r.height, color: cs.color, size: parseFloat(cs.fontSize), op: parseFloat(el.style.opacity || 1) });
        }
      }
      return res;
    });
    const shown = (await page.screenshot()).toString('base64');
    await page.evaluate(() => { document.getElementById('labels').style.visibility = 'hidden'; }); await L.sleep(400);
    const raw = (await page.screenshot()).toString('base64');
    await page.screenshot({ path: L.shot(`contrast-${size}-s${i}-${view}.png`) });
    await ctx.close();
    // analyse pixels in a blank page
    const c2 = await b.newContext(); const pg = await c2.newPage();
    parts.forEach(p => { const t = parseRgba(p.color); const al = t.a * p.op; p.tl = lum(t.r * al + 5 * (1 - al), t.g * al + 5 * (1 - al), t.b * al + 5 * (1 - al)); });
    const stats = await pg.evaluate(async ({ shown, raw, parts }) => {
      const load = async d => { const im = new Image(); im.src = 'data:image/png;base64,' + d; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x; };
      const A = await load(shown), B = await load(raw);
      const lum = (r, g, b) => { const f = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      return parts.map(p => {
        const x = Math.max(0, Math.round(p.x)), y = Math.max(0, Math.round(p.y)), w = Math.max(1, Math.round(p.w)), h = Math.max(1, Math.round(p.h));
        const grab = ctx => { const d = ctx.getImageData(x, y, Math.min(w, ctx.canvas.width - x), Math.min(h, ctx.canvas.height - y)).data; const L = []; for (let k = 0; k < d.length; k += 4) L.push(lum(d[k], d[k + 1], d[k + 2])); return L.sort((a, b) => a - b); };
        const pc = (a, q) => a[Math.min(a.length - 1, Math.floor(a.length * q))];
        const ra = grab(B), sh = grab(A);
        const nt = sh.filter(v => v < 0.5 * p.tl); return { rawP50: pc(ra, 0.5), rawP95: pc(ra, 0.95), shownP50: pc(nt.length ? nt : sh, 0.5), shownP95: pc(nt.length ? nt : sh, 0.95) };
      });
    }, { shown, raw, parts });
    await c2.close();
    parts.forEach((p, k) => {
      const t = parseRgba(p.color); const s = stats[k];
      // text colour composited over the backed median background, at the label's opacity
      const bgv = 5; const alpha = t.a * p.op; const tl = lum(t.r * alpha + bgv * (1 - alpha), t.g * alpha + bgv * (1 - alpha), t.b * alpha + bgv * (1 - alpha));
      const cr = bgL => (Math.max(tl, bgL) + 0.05) / (Math.min(tl, bgL) + 0.05);
      out.push({ sentence: i, view, label: p.lab, kind: p.kind, fontPx: p.size, textLum: +tl.toFixed(3), contrast_vs_backed_median: +cr(s.shownP50).toFixed(2), contrast_vs_raw_median: +cr(s.rawP50).toFixed(2), contrast_vs_raw_p95_brightest_line: +cr(s.rawP95).toFixed(2), contrast_vs_backed_p95_nontext: +cr(s.shownP95).toFixed(2) });
    });
  }
  fs.writeFileSync(`${L.ROOT}/contrast-${size}.json`, JSON.stringify(out, null, 1));
  const worst = [...out].sort((a, b) => a.contrast_vs_backed_p95_nontext - b.contrast_vs_backed_p95_nontext).slice(0, 12);
  console.table(worst.map(w => ({ s: w.sentence, v: w.view, lab: w.label.slice(0, 26), kind: w.kind, px: w.fontPx, med: w.contrast_vs_backed_median, rawMed: w.contrast_vs_raw_median, rawP95: w.contrast_vs_raw_p95_brightest_line, backedP95: w.contrast_vs_backed_p95_nontext })));
  console.log('labels measured', new Set(out.map(o => o.sentence + o.view + o.label)).size);
  await b.close();
})();
