// Reusable layout measurement: collects label / headline / timeline / panel rectangles in the page and counts collisions.
// Evaluated inside the page. Returns {vw,vh,labels:[{t,x,y,w,h}],head:[rects],timeline:rect|null,panel:[rects],topbar:[rects],view}
module.exports.MEASURE = () => {
  const vw = innerWidth, vh = innerHeight;
  const R = r => ({ x: r.left, y: r.top, w: r.width, h: r.height });
  const vis = el => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05; };
  const labels = [];
  for (const el of document.querySelectorAll('.hop-label')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2) continue;
    const cs = getComputedStyle(el);
    const pl = parseFloat(cs.paddingLeft), pr = parseFloat(cs.paddingRight), pt = parseFloat(cs.paddingTop), pb = parseFloat(cs.paddingBottom);
    labels.push({ t: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 60), op: +parseFloat(el.style.opacity || 1).toFixed(2), x: r.left + pl, y: r.top + pt, w: r.width - pl - pr, h: r.height - pt - pb, fx: r.left, fy: r.top, fw: r.width, fh: r.height });
  }
  const textRects = el => { const rg = document.createRange(); rg.selectNodeContents(el); return [...rg.getClientRects()].filter(r => r.width > 1 && r.height > 1).map(R); };
  const body = document.body;
  const atlasOn = !document.getElementById('atlas').hidden;
  const sl = document.getElementById('sentence-line');
  let head = [];
  if (atlasOn) head = textRects(document.getElementById('atlas-sentence'));
  else if (sl && vis(sl)) head = [...sl.querySelectorAll('.w')].flatMap(w => { const r = w.getBoundingClientRect(); return r.width ? [R(r)] : []; });
  const tl = document.getElementById('timeline');
  const timeline = tl && !tl.hidden ? R(tl.getBoundingClientRect()) : null;
  const panel = [];
  if (atlasOn) for (const id of ['atlas-stats', 'atlas-entry', 'atlas-legend']) { const e = document.getElementById(id); if (e && !e.hidden) panel.push(...textRects(e)); }
  if (atlasOn) for (const e of document.querySelectorAll('.atlas__actions .btn, .atlas__view, .atlas__credit')) { if (e.hidden) continue; const r = e.getBoundingClientRect(); if (r.width) panel.push(R(r)); }
  const wc = document.getElementById('wordcard'); if (wc && !wc.hidden) panel.push(R(wc.getBoundingClientRect()));
  const topbar = [...document.querySelectorAll('.topbar .mark, .topbar__nav > *')].filter(e => e.offsetParent !== null).map(e => R(e.getBoundingClientRect()));
  return { vw, vh, labels, head, timeline, panel, topbar, view: body.dataset.view || 'globe', state: body.dataset.state, atlasOn, year: document.getElementById('year-num').textContent + document.getElementById('year-era').textContent };
};
const inter = (a, b) => { const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); return w > 1 && h > 1 ? w * h : 0; };
module.exports.inter = inter;
// counts for one sample; returns sets of keys so repeated frames of the same collision count once per run
module.exports.COUNT = (m) => {
  const out = { ll: [], lh: [], lt: [], lp: [], lb: [], out: [] };
  const L = m.labels;
  for (let i = 0; i < L.length; i++) {
    for (let j = i + 1; j < L.length; j++) if (inter(L[i], L[j]) >= 6) out.ll.push([L[i].t.slice(0, 22), L[j].t.slice(0, 22)].sort().join(' | '));
    const a = L[i];
    if (m.head.some(r => inter(a, r) >= 6)) out.lh.push(a.t.slice(0, 30));
    if (m.timeline && inter(a, m.timeline) >= 6) out.lt.push(a.t.slice(0, 30));
    if (m.panel.some(r => inter(a, r) >= 6)) out.lp.push(a.t.slice(0, 30));
    if (m.topbar.some(r => inter(a, r) >= 6)) out.lb.push(a.t.slice(0, 30));
    if (a.x < 0 || a.y < 0 || a.x + a.w > m.vw || a.y + a.h > m.vh) out.out.push(a.t.slice(0, 30));
  }
  return out;
};
