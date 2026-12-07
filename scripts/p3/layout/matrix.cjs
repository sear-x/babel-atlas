// Phase 3 gate part 2: the screenshot matrix and the extended layout check, in one command.
//   npm run build:standalone && node scripts/p3/layout/matrix.cjs [desk tab phone] [--posters]
// For each of the 20 sentences below and each size (1440x900, 1024x768, 390x844):
//   playback (globe) at about 7 s, results on the globe, results on the flat map -> docs/screens/p3/matrix/
// and, in each of those states, the layout facts:
//   ll labels overlapping labels, lh labels on the headline sentence, lt on the timeline, lp on the results
//   panel or word card, lb on the top bar, out labels off the screen, lr labels whose text box has a route
//   running through it (coloured route pixels found under the label's text with the labels hidden),
//   small text below 11 px anywhere visible, low contrast: label text under 4.5:1 against the pixels
//   actually behind it (with its backing).
// --posters also saves both posters of every sentence (desk). Results: docs/screens/p3/matrix/matrix-<sizes>.json
// and a summary on stdout. Every screenshot is meant to be looked at as well (P3.4 part 2).
const L = require('./lib.cjs'); const M = require('./measure.cjs'); const fs = require('fs'); const path = require('path');

const SENTS = [
  'The admiral drank coffee and tea with sugar on a sofa',
  'A shy kangaroo ate chocolate and tomatoes in the kindergarten',
  'I went to the shop and bought some bread and milk', // all Germanic
  'The tycoon sang karaoke after the tsunami with tea and ketchup',
  'The sultan sipped syrup and coffee in an alcove', // Arabic
  'The shaman wore pajamas and ate yogurt in the bungalow',
  'My mother loves her daughter and her father',
  'The guru played a guitar near the cobra and the zebra',
  'Our avatar practised yoga and karma with a lemon and some algebra in the jungle', // Sanskrit, Arabic, long
  'The whisky and the shamrock warmed the clan at the loch', // Celtic
  'We had a sauna, then sushi, ramen and a banana by the igloo', // Finnic, Japanese, Inuit
  'The robot read a book about the boomerang and the chimpanzee', // Czech, Australian, Bantu
  'A jubilee of cherubs sang hallelujah on the sabbath', // Hebrew
  'The philosopher and the democrat argued about the theatre and the cosmos', // Greek
  'Blorf and zingwhap went grummeling through the fliptastic snorkwidget', // unknown words
  'Her homework and the breakfast were on the sunflower tablecloth by the bookcase', // compounds
  'She left the bank and went down to the river bank to rest on the left side', // ambiguous
  'The ketchup, the tea, the typhoon and the tycoon all came by ship from the far east of the old silk road towards the north sea', // long
  'The taboo tattoo and the ukulele came from the lagoon of the atoll', // Polynesian
  'Pyjamas, shampoo, bungalow, curry and the mango came to English in the days of the Raj', // Indo-Aryan, Dravidian
];
const sizes = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const SIZES = sizes.length ? sizes : ['desk', 'tab', 'phone'];
const POSTERS = process.argv.includes('--posters');
const OUT = path.join(L.ROOT, 'matrix');
fs.mkdirSync(OUT, { recursive: true });

const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// every visible text node's computed size (px) below 11
const SMALL = () => {
  const bad = [];
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.textContent.trim()) continue;
    const el = n.parentElement; if (!el) continue;
    const cs = getComputedStyle(el);
    if (el.closest('[hidden], dialog:not([open]), noscript, script, style')) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    if (cs.visibility === 'hidden' || +cs.opacity === 0) continue;
    let o = 1; for (let e = el; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; if (o < 0.05) continue;
    if (cs.color.endsWith(', 0)')) continue; // transparent (a hidden tick)
    const sz = parseFloat(cs.fontSize);
    if (sz < 10.95 && !el.closest('sub, sup')) bad.push(`${sz}px "${n.textContent.trim().slice(0, 24)}" (${el.className || el.tagName})`);
  }
  return [...new Set(bad)];
};
// label text boxes (form, language, date): rectangles to test against the pixels behind them
const LABEL_PARTS = () => {
  const res = [];
  for (const el of document.querySelectorAll('.hop-label')) {
    if (parseFloat(el.style.opacity || 1) < 0.85) continue;
    const lab = el.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);
    for (const p of el.querySelectorAll('b, em, span:not(.form-native):not(.lf-short):not(.lf-full)')) {
      const r = p.getBoundingClientRect(); if (r.width < 3 || r.height < 3) continue;
      res.push({ lab, x: r.left, y: r.top, w: r.width, h: r.height, color: getComputedStyle(p).color });
    }
  }
  return res;
};

// in the page: decode both screenshots and test every label text box (route pixels under it with the labels
// hidden; contrast of the text colour against the background pixels behind it, backing included)
const ANALYZE = async ({ shown, bare, parts }) => {
  const load = (b64) => new Promise((ok) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); ok(x.getImageData(0, 0, im.width, im.height)); }; im.src = 'data:image/png;base64,' + b64; });
  const A = await load(shown), B = await load(bare);
  const lum = (r, g, b) => { const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const px = (img, x, y) => { const o = (img.width * y + x) * 4; return [img.data[o], img.data[o + 1], img.data[o + 2]]; };
  const lr = [], low = [];
  for (const p of parts) {
    const fg = p.color.match(/[\d.]+/g).map(Number);
    const fgL = lum(fg[0], fg[1], fg[2]);
    let route = 0; const bg = [];
    for (let y = Math.max(0, Math.round(p.y)); y < Math.min(B.height, Math.round(p.y + p.h)); y++)
      for (let x = Math.max(0, Math.round(p.x)); x < Math.min(B.width, Math.round(p.x + p.w)); x++) {
        const [r, g, b] = px(B, x, y); const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx > 90 && mx - mn > 60) route++;
        const l = lum(...px(A, x, y)); if (l < fgL * 0.35) bg.push(l);
      }
    if (route > 6) lr.push(p.lab + ' (' + route + ' px)');
    if (bg.length) { bg.sort((a, b) => a - b); const bgL = bg[Math.floor(bg.length * 0.5)]; /* the median: anti-aliased glyph edges are not background */ const a = fg[3] ?? 1; const tl = fgL * a + bgL * (1 - a); const cr = (Math.max(tl, bgL) + 0.05) / (Math.min(tl, bgL) + 0.05); if (cr < 4.5) low.push(p.lab + ': ' + cr.toFixed(2)); }
  }
  return { lr, low };
};
// planner's review round 1: the interface checks. tk: timeline tick labels touching each other, the buttons or
// the year counter; lone: a statistic or legend item alone on its last line; pct: shares not adding to 100;
// clip: results text cut by the window edge
const UI = () => {
  const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.closest('[hidden]') && getComputedStyle(el).color !== 'rgba(0, 0, 0, 0)' && !el.classList.contains('is-quiet'); };
  const R = (el) => el.getBoundingClientRect();
  const hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const tk = [];
  const tl = document.getElementById('timeline');
  if (tl && !tl.hidden) {
    const ticks = [...tl.querySelectorAll('.timeline__ticks i')].filter(vis);
    const others = [...tl.querySelectorAll('.timeline__actions .btn, .timeline__year')].filter((e) => R(e).width);
    ticks.forEach((t, i) => { ticks.slice(i + 1).forEach((u) => hit(R(t), R(u)) && tk.push(`${t.textContent} / ${u.textContent}`)); others.forEach((o) => hit(R(t), R(o)) && tk.push(`${t.textContent} / ${o.id || o.className}`)); });
  }
  const lone = [];
  const atlas = document.getElementById('atlas');
  if (atlas && !atlas.hidden) for (const sel of ['#atlas-stats .st', '#atlas-legend li']) {
    const items = [...document.querySelectorAll(sel)].filter((e) => R(e).width);
    const tops = [...new Set(items.map((e) => Math.round(R(e).top / 4)))];
    if (tops.length > 1 && items.length > 2) { const last = Math.max(...tops); if (items.filter((e) => Math.round(R(e).top / 4) === last).length === 1) lone.push(sel); }
  }
  const pcts = [...document.querySelectorAll('#atlas-stats .st b')].map((b) => b.textContent).filter((t) => /%$/.test(t)).map(parseFloat);
  const pct = pcts.length && Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) > 0.01 ? [pcts.join('+')] : [];
  const clip = [];
  if (atlas && !atlas.hidden) for (const el of atlas.querySelectorAll('p, li, .btn')) { const r = R(el); if (r.width && (r.bottom > innerHeight + 1 || r.right > innerWidth + 1) && getComputedStyle(atlas).overflowY !== 'auto') clip.push((el.className || el.tagName) + ''); }
  // the interface text boxes, for the map-under-text check
  const boxes = [...document.querySelectorAll('.topbar a, .topbar .btn, #sentence-line .w, .timeline__ticks i, .timeline__actions .btn, .timeline__year, #atlas-sentence, #atlas-stats, #atlas-entry, #atlas-legend li, .atlas__credit, #atlas-view')]
    .filter((e) => { if (e.closest('[hidden]') || !R(e).width) return false; let o = 1; for (let p = e; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; return o > 0.05; }).map((e) => { const r = R(e); return { x: r.left, y: r.top, w: r.width, h: r.height, lab: (e.id || e.className || e.tagName) + ' ' + e.textContent.trim().slice(0, 16) }; })
    .filter((b) => b.y < innerHeight && b.y + b.h > 0);
  return { tk, lone, pct, clip, boxes };
};
// map pixels under interface text: the same view with the map (canvas) hidden; any box whose pixels change
// shows the map through it
const UNDER = async ({ shown, bare, boxes }) => {
  const load = (b64) => new Promise((ok) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d'); x.drawImage(im, 0, 0); ok(x.getImageData(0, 0, im.width, im.height)); }; im.src = 'data:image/png;base64,' + b64; });
  const A = await load(shown), B = await load(bare);
  const out = [];
  for (const b of boxes) {
    let n = 0, tot = 0;
    for (let y = Math.max(0, Math.round(b.y)); y < Math.min(A.height, Math.round(b.y + b.h)); y++) for (let x = Math.max(0, Math.round(b.x)); x < Math.min(A.width, Math.round(b.x + b.w)); x++) {
      const o = (A.width * y + x) * 4; tot++;
      if (Math.abs(A.data[o] - B.data[o]) + Math.abs(A.data[o + 1] - B.data[o + 1]) + Math.abs(A.data[o + 2] - B.data[o + 2]) > 24) n++;
    }
    if (tot && n / tot > 0.01) out.push(`${b.lab} (${((100 * n) / tot).toFixed(1)}%)`);
  }
  return out;
};
async function facts(page, tag) {
  const m = await page.evaluate(M.MEASURE);
  const c = M.COUNT(m);
  const small = await page.evaluate(SMALL);
  const parts = await page.evaluate(LABEL_PARTS);
  const ui = await page.evaluate(UI);
  const res = { ll: c.ll, lh: c.lh, lt: c.lt, lp: c.lp, lb: c.lb, out: c.out, lr: [], small, lowContrast: [], labels: m.labels.length, tk: ui.tk, lone: ui.lone, pct: ui.pct, clip: ui.clip, under: [] };
  {
    // (the grain overlay and labels are hidden in both shots: they are not the map)
    await page.evaluate(() => { for (const s of ['.grain', '#labels']) { const e = document.querySelector(s); if (e) e.style.visibility = 'hidden'; } });
    const shown = (await page.screenshot()).toString('base64');
    await page.evaluate(() => { document.getElementById('gl').style.visibility = 'hidden'; });
    const bare = (await page.screenshot()).toString('base64');
    await page.evaluate(() => { for (const s of ['.grain', '#labels', '#gl']) { const e = document.querySelector(s); if (e) e.style.visibility = ''; } });
    res.under = await page.evaluate(UNDER, { shown, bare, boxes: ui.boxes });
  }
  if (parts.length) {
    const shown = (await page.screenshot()).toString('base64');
    await page.evaluate(() => { document.getElementById('labels').style.visibility = 'hidden'; });
    await L.sleep(300);
    const bare = (await page.screenshot()).toString('base64');
    await page.evaluate(() => { document.getElementById('labels').style.visibility = ''; });
    const r = await page.evaluate(ANALYZE, { shown, bare, parts });
    res.lr = r.lr; res.lowContrast = r.low;
  }
  return res;
}

(async () => {
  const b = await L.launch();
  const all = [];
  for (const size of SIZES) for (let i = 0; i < SENTS.length; i++) {
    const { ctx, page } = await L.open(b, size, SENTS[i]);
    const row = { i, sentence: SENTS[i], size };
    try {
      await page.waitForSelector('#skip-btn', { state: 'visible', timeout: 30000 });
      await L.sleep(7000);
      await page.screenshot({ path: path.join(OUT, `s${String(i).padStart(2, '0')}-${size}-1play.png`) });
      // (paused while measuring: the year counter and the camera must not change between the two shots of the
      // map-under-text check)
      await page.click('#pause-btn').catch(() => {});
      await L.sleep(400);
      row.play = await facts(page, 'play');
      if (await page.isVisible('#skip-btn')) await page.click('#skip-btn', { timeout: 5000 }).catch(() => {}); // a short sentence may already be done
      await page.waitForFunction(() => !document.getElementById('atlas').hidden, null, { timeout: 30000 });
      await L.sleep(3000);
      const first = await page.evaluate(() => document.body.dataset.view || 'globe');
      row.autoView = first;
      for (const view of first === 'flat' ? ['flat', 'globe'] : ['globe', 'flat']) {
        if ((await page.evaluate(() => document.body.dataset.view || 'globe')) !== view) { await page.click(`#atlas-view button[data-view=${view}]`); await L.sleep(3400); }
        await page.screenshot({ path: path.join(OUT, `s${String(i).padStart(2, '0')}-${size}-${view === 'globe' ? '2globe' : '3flat'}.png`) });
        row[view] = await facts(page, view);
      }
      if (POSTERS && size === 'desk') for (const shape of ['tall', 'wide']) {
        await page.click(`#save-shape button[data-shape=${shape}]`);
        const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.click('#save-btn')]);
        await dl.saveAs(path.join(OUT, `s${String(i).padStart(2, '0')}-poster-${shape}.png`));
        await L.sleep(400);
      }
    } catch (e) { row.error = String(e.message).slice(0, 200); }
    all.push(row);
    const sum = ['play', 'globe', 'flat'].map((k) => row[k] ? `${k}: ${['ll', 'lh', 'lt', 'lp', 'lb', 'out', 'lr', 'small', 'lowContrast', 'tk', 'lone', 'pct', 'clip', 'under'].map((q) => row[k][q].length ? `${q}=${row[k][q].length}` : '').filter(Boolean).join(' ') || 'clean'}` : `${k}: -`).join(' | ');
    console.log(`${size} s${i} [${row.autoView || '?'}] ${row.error ? 'ERROR ' + row.error : sum}`);
    await ctx.close();
  }
  await b.close();
  const file = path.join(OUT, `matrix${SIZES.length === 3 ? '' : '-' + SIZES.join('-')}.json`);
  fs.writeFileSync(file, JSON.stringify(all, null, 1));
  console.log('->', file);
})();
