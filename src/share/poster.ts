import { loadCoast, type CoastFields } from '../gl/coast';
import { inSelection, type ResolvedWord, type Token } from '../data/types';
import { familyColor, familyLabel, originStats, textInk, wordFamily } from '../ui/families';
import { tokenSpace } from '../data/tokenize';
import { equalEarth } from './projection';
import { formRuns, hopFormText, NO_ITALIC, RTL } from '../ui/forms';

/** Fonts the posters must use; we wait for them so the image never falls back to a system font. */
export const POSTER_FONTS = {
  serif: '"Fraunces Variable", "Babel Latin", "Babel Greek", Georgia, serif',
  sans: '"Inter Variable", "Babel Latin", "Babel Greek", system-ui, sans-serif',
  mono: '"JetBrains Mono Variable", ui-monospace, monospace',
};

const INK = '#05060a';
const BONE = '#ede6d6';
const BONE2 = 'rgba(237,230,214,0.72)';
const BONE3 = 'rgba(237,230,214,0.46)';
const NOW = '#f7e3b5'; // fresh pale-gold ink (item G; was cyan)
const DEEP = '#ffc46b';

export interface PosterInput {
  words: ResolvedWord[];
  tokens: Token[];
}

export type PosterSize = 'tall' | 'wide';
export const POSTER_DIMS: Record<PosterSize, [number, number]> = { tall: [1200, 1500], wide: [1200, 630] };

/** The coastlines for flat maps: the same distance fields the globe engraves (item G). */
export function loadLand(): Promise<CoastFields> {
  return loadCoast();
}

export async function ensureFonts(): Promise<boolean> {
  const specs = [
    `300 64px ${POSTER_FONTS.serif}`,
    `italic 300 64px ${POSTER_FONTS.serif}`,
    `400 20px ${POSTER_FONTS.sans}`,
    `500 20px ${POSTER_FONTS.sans}`,
    `400 16px ${POSTER_FONTS.mono}`,
  ];
  await Promise.all(specs.map((s) => document.fonts.load(s, 'Aa*ʰāἄḱệ'))); // Latin, extended Latin and Greek (Phase 2 item 17)
  await document.fonts.ready;
  return specs.every((s) => document.fonts.check(s));
}

// ---------- geometry ----------
const RAD = Math.PI / 180;
function toVec(lat: number, lon: number): [number, number, number] {
  return [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
}
function toLatLon(v: [number, number, number]): [number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [Math.asin(v[1] / l) / RAD, Math.atan2(v[0], v[2]) / RAD];
}
/** Great-circle points from a to b (lat/lon), unwrapped so longitudes don't jump at ±180. */
function greatCircle(a: [number, number], b: [number, number], n: number): [number, number][] {
  const va = toVec(a[0], a[1]);
  const vb = toVec(b[0], b[1]);
  const dot = Math.min(1, Math.max(-1, va[0] * vb[0] + va[1] * vb[1] + va[2] * vb[2]));
  const om = Math.acos(dot);
  const out: [number, number][] = [];
  let prevLon = a[1];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    let v: [number, number, number];
    if (om < 1e-4) v = va;
    else {
      const s = Math.sin(om);
      const k1 = Math.sin((1 - t) * om) / s;
      const k2 = Math.sin(t * om) / s;
      v = [va[0] * k1 + vb[0] * k2, va[1] * k1 + vb[1] * k2, va[2] * k1 + vb[2] * k2];
    }
    const [lat, lon0] = toLatLon(v);
    let lon = lon0;
    while (lon - prevLon > 180) lon -= 360;
    while (lon - prevLon < -180) lon += 360;
    prevLon = lon;
    out.push([lat, lon]);
  }
  return out;
}

/**
 * Phase 3 visual item 1: every flat map (the posters and the no-WebGL fallback) is one fixed sheet: the whole
 * world in Equal Earth, centred on 11° E as in the app, sized to its box, the frame hugging the sheet.
 */
interface View {
  x: number;
  y: number;
  w: number;
  h: number;
  /** sheet centre on the canvas */
  cx: number;
  cy: number;
  /** canvas px per Equal Earth unit */
  s: number;
}
const SHEET_LON0 = 11;
const R = Math.PI / 180;
const wrap180 = (l: number) => ((((l + 180) % 360) + 360) % 360) - 180;
const [EE_X] = equalEarth(0, Math.PI), [, EE_Y] = equalEarth(Math.PI / 2, 0);

/** The whole-world sheet sized to fit inside box (a small margin), centred in it. */
function fitView(box: { x: number; y: number; w: number; h: number }, margin = 10): View {
  const sc = Math.min((box.w - 2 * margin) / (2 * EE_X), (box.h - 2 * margin) / (2 * EE_Y));
  const w = 2 * EE_X * sc + 2 * margin, h = 2 * EE_Y * sc + 2 * margin;
  const x = box.x + (box.w - w) / 2, y = box.y + (box.h - h) / 2;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2, s: sc };
}
function px(v: View, lat: number, lon: number): [number, number] {
  const [X, Y] = equalEarth(lat * R, wrap180(lon - SHEET_LON0) * R);
  return [v.cx + X * v.s, v.cy - Y * v.s];
}
/** Inverse Equal Earth: canvas point to [lat, lon] in degrees, or null off the sheet. */
function unproject(v: View, x: number, y: number): [number, number] | null {
  const X = (x - v.cx) / v.s, Y = -(y - v.cy) / v.s;
  if (Math.abs(Y) > EE_Y) return null;
  const t = eeT(Y);
  const lat = Math.asin(Math.min(1, Math.sin(t) / EM)) / R;
  const lon = (EM * X * eeD(t)) / Math.cos(t) / R;
  if (Math.abs(lon) > 180) return null;
  return [lat, wrap180(lon + SHEET_LON0)];
}
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, EM = Math.sqrt(3) / 2;
const eeD = (t: number) => { const t2 = t * t, t6 = t2 * t2 * t2; return A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2); };
function eeT(Y: number): number {
  let t = Y / A1;
  for (let k = 0; k < 6; k++) { const t2 = t * t, t6 = t2 * t2 * t2; t -= (t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)) - Y) / eeD(t); }
  return t;
}
/** The sheet's outline (the two edge meridians) as a closed path. */
function sheetOutline(ctx: CanvasRenderingContext2D, v: View): void {
  ctx.beginPath();
  for (let lat = -90; lat <= 90; lat += 2) { const [x, y] = px(v, lat, SHEET_LON0 + 179.999); if (lat === -90) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  for (let lat = 90; lat >= -90; lat -= 2) { const [x, y] = px(v, lat, SHEET_LON0 - 179.999); ctx.lineTo(x, y); }
  ctx.closePath();
}

// ---------- drawing ----------
function wrapWords(ctx: CanvasRenderingContext2D, parts: { text: string; color: string; space: boolean }[], maxW: number): { text: string; color: string; x: number }[][] {
  const lines: { text: string; color: string; x: number }[][] = [[]];
  let x = 0;
  const sp = ctx.measureText(' ').width;
  for (const p of parts) {
    const w = ctx.measureText(p.text).width;
    const gap = p.space && x > 0 ? sp : 0;
    if (x + gap + w > maxW && x > 0 && p.space) {
      lines.push([]);
      x = 0;
    } else x += gap;
    lines[lines.length - 1].push({ text: p.text, color: p.color, x });
    x += w;
  }
  return lines;
}

function sentenceParts(words: ResolvedWord[], tokens: Token[]) {
  const byToken = new Map<number, ResolvedWord>();
  for (const w of words) if (!byToken.has(w.index)) byToken.set(w.index, w);
  // (Phase 3 build 3: a piece holding several words, the untraced tail of a long sentence, is split into its
  // words so that it wraps like the rest and never runs past the column, review B8)
  return tokens.flatMap((t, i) => {
    const w = byToken.get(i);
    const color = w && w.status !== 'missing' ? textInk(familyColor(wordFamily(w))) : BONE3;
    const space = tokenSpace(t, i).length > 0;
    return (t.pre + t.text + t.post).split(/\s+/).filter(Boolean).map((text, k) => ({ text, color, space: k > 0 || space }));
  });
}

/**
 * The engraved land for a flat map, at the canvas's real pixel size: a faint land tone, a fine coastline
 * and engraver's water-lines out to sea, worked out pixel by pixel from the coast distance fields exactly
 * like the globe's shader. Cached, because the flat fallback redraws when a word is selected.
 */
let engraveCache: { key: string; canvas: HTMLCanvasElement } | null = null;
function engrave(ctx: CanvasRenderingContext2D, coast: CoastFields, view: View, box: { x: number; y: number; w: number; h: number }, scale: number): void {
  const T = ctx.getTransform();
  const ow = Math.max(1, Math.round(box.w * T.a));
  const oh = Math.max(1, Math.round(box.h * T.d));
  const key = [ow, oh, view.cx - box.x, view.cy - box.y, view.s, scale].map((v) => v.toFixed(4)).join('|');
  if (engraveCache?.key !== key) {
    const off = document.createElement('canvas');
    off.width = ow;
    off.height = oh;
    const octx = off.getContext('2d')!;
    const img = octx.createImageData(ow, oh);
    // degrees per device pixel at the sheet's centre (Equal Earth is nearly true to scale there)
    const px2deg = 1 / (view.s * T.a * R * 1.0);
    const s = scale * T.a; // device pixels per poster pixel
    const lineA = (x: number, w: number) => Math.max(0, Math.min(1, w * 0.5 + 0.5 - Math.abs(x)));
    // water-line positions (device px from the coast) and strengths, as on the globe
    const wl: [number, number][] = [];
    for (let k = 0, pos = 0, gap = 4.5 * s; k < 5; k++, gap *= 1.4) wl.push([(pos += gap), 0.26 * 0.68 ** k]);
    const D = coast.world.D;
    for (let j = 0; j < oh; j++) {
      for (let i = 0; i < ow; i++) {
        const ll = unproject(view, box.x + (i + 0.5) / T.a, box.y + (j + 0.5) / T.d);
        if (!ll) continue;
        const [lat, lon] = ll;
        const d = coast.at(lat, lon);
        const dp = d / px2deg;
        const land = 1 - Math.max(0, Math.min(1, (dp + 0.6) / 1.2));
        const shore = Math.exp(Math.min(0, d) / 0.3);
        let ink = lineA(dp, 1.0 * s) * 0.7;
        if (dp > 0 && d < D * 0.97) {
          const far = 1 - Math.max(0, Math.min(1, (d - D * 0.5) / (D * 0.45)));
          let w = 0;
          for (const [pos, a] of wl) w = Math.max(w, lineA(dp - pos, 0.7 * s) * a);
          ink = Math.max(ink, w * far);
        }
        const tone = land * (0.05 + 0.04 * shore);
        const a = tone + ink * (1 - tone);
        const o = (j * ow + i) * 4;
        img.data[o] = 237;
        img.data[o + 1] = 230;
        img.data[o + 2] = 214;
        img.data[o + 3] = Math.round(a * 255);
      }
    }
    octx.putImageData(img, 0, 0);
    engraveCache = { key, canvas: off };
  }
  ctx.drawImage(engraveCache.canvas, box.x, box.y, box.w, box.h);
}

/** A fine double rule round the map with small ticks where the graticule meets it, and a north mark. */
function chartFrame(ctx: CanvasRenderingContext2D, view: View, box: { x: number; y: number; w: number; h: number }, s: number): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(237,230,214,0.42)';
  ctx.lineWidth = 1;
  ctx.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
  ctx.strokeStyle = 'rgba(237,230,214,0.16)';
  ctx.strokeRect(box.x + 4.5 * s, box.y + 4.5 * s, box.w - 9 * s, box.h - 9 * s);
  ctx.strokeStyle = 'rgba(237,230,214,0.38)';
  ctx.beginPath();
  // ticks where the parallels (straight in Equal Earth) meet the frame
  for (let lat = -85; lat <= 85; lat += 5) {
    const [, y] = px(view, lat, 0);
    if (y < box.y + 6 * s || y > box.y + box.h - 6 * s) continue;
    const t = (lat % 15 === 0 ? 4.5 : 2.5) * s;
    ctx.moveTo(box.x, y); ctx.lineTo(box.x + t, y);
    ctx.moveTo(box.x + box.w, y); ctx.lineTo(box.x + box.w - t, y);
  }
  ctx.stroke();
  // north mark: a slim needle and a small N, top right inside the frame
  const nx = box.x + box.w - 22 * s, ny = box.y + 34 * s;
  ctx.fillStyle = 'rgba(237,230,214,0.55)';
  ctx.beginPath(); ctx.moveTo(nx, ny - 14 * s); ctx.lineTo(nx + 3 * s, ny); ctx.lineTo(nx - 3 * s, ny); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(237,230,214,0.35)';
  ctx.beginPath(); ctx.moveTo(nx, ny); ctx.lineTo(nx, ny + 9 * s); ctx.stroke();
  ctx.font = `400 ${9 * s}px ${POSTER_FONTS.mono}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('N', nx, ny - 17 * s);
  ctx.textAlign = 'left';
  ctx.restore();
}

/** Width the glyphs really cover: the advance, or the ink if that reaches further (slanted or joined scripts). */
function inkWidth(ctx: CanvasRenderingContext2D, t: string): number {
  const m = ctx.measureText(t);
  return Math.max(m.width, (m.actualBoundingBoxLeft || 0) + (m.actualBoundingBoxRight || 0));
}

/**
 * Phase 2 item 23: an end-point label's forms ("*kʷorkeh₂ · أَمِير +2"), measured and drawn piece by piece.
 * Each form is its own run, left to right, so a right-to-left form is never reordered with its neighbours
 * and its width is measured on its own; raised and lowered characters are drawn as small ordinary letters.
 */
function formLabel(ctx: CanvasRenderingContext2D, forms: string[], size: number): { width: number; draw: (x: number, y: number) => void } {
  type Piece = { t: string; font: string; dy: number; w: number; dx: number };
  const pieces: Piece[] = [];
  let x = 0;
  const add = (t: string, font: string, dy: number, pad = 0) => {
    ctx.font = font;
    const w = inkWidth(ctx, t);
    pieces.push({ t, font, dy, w, dx: x });
    x += w + pad;
  };
  const shown = forms.slice(0, 3);
  shown.forEach((f, i) => {
    const upright = NO_ITALIC.test(f);
    const style = upright ? '' : 'italic ';
    const font = (px: number) => `${style}400 ${px}px ${upright ? POSTER_FONTS.sans : POSTER_FONTS.serif}`;
    if (RTL.test(f) || upright) add(f, font(size * (upright ? 0.92 : 1)), 0, size * 0.08);
    else for (const r of formRuns(f)) add(r.t, font(r.k ? size * 0.66 : size), r.k * size * (r.k > 0 ? 0.3 : 0.22));
    if (i < shown.length - 1) add(' · ', `400 ${size}px ${POSTER_FONTS.serif}`, 0);
  });
  // (Phase 3 build 3, review B10: words a visitor understands, as in the app, never "+2")
  if (forms.length > 3) add(`  and ${forms.length - 3} more`, `italic 400 ${size * 0.72}px ${POSTER_FONTS.serif}`, 0);
  return {
    width: x,
    draw(x0, y0) {
      const dir = ctx.direction;
      ctx.direction = 'ltr';
      for (const p of pieces) {
        ctx.font = p.font;
        ctx.fillText(p.t, x0 + p.dx, y0 - p.dy);
      }
      ctx.direction = dir;
    },
  };
}

export function drawMap(ctx: CanvasRenderingContext2D, land: CoastFields, words: ResolvedWord[], box: { x: number; y: number; w: number; h: number }, scale: number, selected = -1, framed = true) {
  const paths = words.filter((w) => w.hops.length > 1).map((w) => w.hops.map((h) => [h.lat, h.lon] as [number, number]));
  const segsPerWord = words.map((w) => {
    const out: { pts: [number, number][]; bor: boolean; unsure: boolean; ult: boolean }[] = [];
    for (let i = 0; i < w.hops.length - 1; i++) {
      const a = w.hops[i], b = w.hops[i + 1];
      const deg = Math.hypot(a.lat - b.lat, a.lon - b.lon);
      out.push({ pts: greatCircle([a.lat, a.lon], [b.lat, b.lon], Math.max(8, Math.round(deg * 1.5))), bor: b.rel === 'bor' || b.rel === 'cal', unsure: !!b.uncertain || b.rel === 'cal', ult: !!b.ultimately });
    }
    return out;
  });
  void paths;
  const view = fitView(box);
  box = { x: view.x, y: view.y, w: view.w, h: view.h };

  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.w, box.h);
  ctx.clip();
  // graticule: fine chart lines every 15° (parallels straight, meridians curved), clipped to the sheet
  ctx.save();
  sheetOutline(ctx, view);
  ctx.clip();
  ctx.strokeStyle = 'rgba(237,230,214,0.07)';
  ctx.lineWidth = 1;
  for (let lon = SHEET_LON0 - 180; lon <= SHEET_LON0 + 180; lon += 15) {
    ctx.beginPath();
    for (let lat = -90; lat <= 90; lat += 3) { const [x, y] = px(view, lat, Math.min(lon, SHEET_LON0 + 179.999)); if (lat === -90) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const [x0, y] = px(view, lat, SHEET_LON0 - 179.999), [x1] = px(view, lat, SHEET_LON0 + 179.999);
    ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
  }
  ctx.restore();
  // the sheet's edge: a fine rule
  sheetOutline(ctx, view);
  ctx.strokeStyle = 'rgba(237,230,214,0.22)';
  ctx.stroke();
  // engraved land: tone, coastline, water-lines
  engrave(ctx, land, view, box, scale);
  // paths as ink strokes: a dark casing so they part from the coastlines, then the line itself in the
  // family's ink; borrowed segments dashed, uncertain ones fainter (item G: no glow underlay)
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const order = words.map((_, i) => i).sort((a, b) => Number(words[b].isFunction) - Number(words[a].isFunction));
  for (const pass of [0, 1]) {
    for (const i of order) {
      const w = words[i];
      const col = familyColor(wordFamily(w));
      for (const s of segsPerWord[i]) {
        ctx.beginPath();
        let lx = NaN;
        s.pts.forEach(([la, lo], j) => {
          const [x, y] = px(view, la, lo);
          if (j === 0 || Math.abs(x - lx) > view.w / 3) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          lx = x;
        });
        const dim = selected >= 0 && !inSelection(words, selected, i) ? 0.25 : 1;
        if (pass === 0) {
          ctx.setLineDash([]);
          ctx.strokeStyle = INK;
          ctx.globalAlpha = (w.isFunction ? 0.4 : 0.75) * dim;
          ctx.lineWidth = 4.5 * scale;
        } else {
          ctx.setLineDash(s.ult ? [1.2 * scale, 4.5 * scale] : s.bor || s.unsure ? [6 * scale, 4 * scale] : []);
          ctx.strokeStyle = col;
          ctx.globalAlpha = (w.isFunction ? 0.55 : 0.95) * dim * (s.unsure ? 0.45 : 1);
          ctx.lineWidth = (w.isFunction ? 1.1 : 1.7) * scale;
        }
        ctx.stroke();
      }
    }
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  // hop points, origin points labelled with the oldest form
  const placed: [number, number, number, number][] = [];
  ctx.textBaseline = 'middle';
  // words ending in the same language share one label ("*sem- · *skub- +2 PROTO-INDO-EUROPEAN"), as on the globe
  const endKey = (w: ResolvedWord) => {
    const o = w.hops[w.hops.length - 1];
    return o.rel === 'root' ? 'en' : o.lang;
  };
  const endForms = new Map<string, string[]>();
  for (const i of order.slice().reverse()) {
    const w = words[i];
    if (w.isFunction || w.hops.length < 2) continue;
    const oh = w.hops[w.hops.length - 1];
    const f = hopFormText(oh) + (oh.uncertain ? '?' : ''); // rare scripts: the transliteration (Phase 2 item 17); ? = uncertain
    const list = endForms.get(endKey(w)) ?? [];
    if (!list.includes(f)) list.push(f);
    endForms.set(endKey(w), list);
  }
  // every stop on the map: a label may not cover another word's stop (Phase 2 item 23)
  const dots: [number, number][] = [];
  for (const w of words) w.hops.forEach((h, j) => j > 0 && dots.push(px(view, h.lat, h.lon) as [number, number]));
  const labelled = new Set<string>();
  for (const i of order.slice().reverse()) {
    const w = words[i];
    const col = familyColor(wordFamily(w));
    w.hops.forEach((h, j) => {
      if (j === 0) return;
      const [x, y] = px(view, h.lat, h.lon);
      // a small ring at every stop; the oldest one gets a dot inside it
      const last = j === w.hops.length - 1;
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(x, y, (last ? 3.6 : 2.4) * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 1 * scale;
      ctx.stroke();
      if (last) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(x, y, 1.4 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    if (w.isFunction || w.hops.length < 2 || labelled.has(endKey(w))) continue;
    labelled.add(endKey(w));
    const o = w.hops[w.hops.length - 1];
    const forms = endForms.get(endKey(w)) ?? [hopFormText(o) + (o.uncertain ? '?' : '')];
    const [x, y] = px(view, o.lat, o.lon);
    // "茶  Middle Chinese": the oldest form plus its language in Latin script (review round 2)
    // item G: an annotation, not a box: the form in italic, the language in small mono capitals
    // Phase 2 item 23: each form is measured and drawn on its own, so right-to-left forms (Arabic) can
    // never be reordered or spill into the language name; only Latin-like scripts are slanted
    const label = formLabel(ctx, forms, 16 * scale);
    const fw = label.width;
    const langFont = `400 ${Math.max(11, 9.5 * scale)}px ${POSTER_FONTS.mono}`;
    const lang = (o.rel === 'root' ? 'English' : o.langName).toUpperCase();
    ctx.font = langFont;
    ctx.letterSpacing = `${0.9 * scale}px`;
    const lw = ctx.measureText(lang).width;
    ctx.letterSpacing = '0px';
    const gap = 6 * scale;
    const tw = fw + gap + lw;
    const hh = 10 * scale;
    const opts: [number, number][] = [[8, 0], [-8 - tw / scale, 0], [8, -15], [8, 15], [-8 - tw / scale, -15], [-8 - tw / scale, 15]];
    for (let k = 2; k <= 5; k++) opts.push([20, -15 * k], [20, 15 * k], [-20 - tw / scale, -15 * k], [-20 - tw / scale, 15 * k]);
    const dotR = 4 * scale;
    const coversDot = (r: number[]) => dots.some(([px0, py0]) => Math.hypot(px0 - x, py0 - y) > 1 && px0 + dotR > r[0] && px0 - dotR < r[2] && py0 + dotR > r[1] && py0 - dotR < r[3]);
    // first try to keep clear of other labels and of every stop; failing that, of other labels only
    const tries = [...opts.map((o) => [...o, 1]), ...opts.map((o) => [...o, 0])];
    for (const [dx, dy, strict] of tries) {
      const rx = x + dx * scale, ry = y + dy * scale;
      const rect: [number, number, number, number] = [rx - 4 * scale, ry - hh, rx + tw + 4 * scale, ry + hh];
      if (rect[0] < box.x || rect[2] > box.x + box.w || rect[1] < box.y || rect[3] > box.y + box.h) continue;
      if (placed.some((q) => rect[0] < q[2] && rect[2] > q[0] && rect[1] < q[3] && rect[3] > q[1])) continue;
      if (strict && coversDot(rect)) continue;
      placed.push(rect);
      // thin leader from the point's ring to the text
      ctx.strokeStyle = 'rgba(237,230,214,0.4)';
      ctx.lineWidth = 0.8 * scale;
      ctx.beginPath(); ctx.moveTo(x + (dx > 0 ? 4 : -4) * scale, y); ctx.lineTo(dx > 0 ? rect[0] : rect[2], ry); ctx.stroke();
      // Phase 3 item 3: a dark backing under every label, so routes and coasts never run through its text
      ctx.fillStyle = 'rgba(5,6,10,0.84)';
      ctx.beginPath();
      ctx.roundRect(rect[0], rect[1] - 2 * scale, rect[2] - rect[0], rect[3] - rect[1] + 4 * scale, 3 * scale);
      ctx.fill();
      // a soft local darkening (a blurred shadow of the text itself) keeps it legible over coastlines
      ctx.shadowColor = 'rgba(5,6,10,0.95)';
      ctx.shadowBlur = 7 * scale;
      ctx.fillStyle = BONE;
      label.draw(rx, ry);
      ctx.fillStyle = BONE2;
      ctx.font = langFont;
      ctx.letterSpacing = `${0.9 * scale}px`;
      ctx.fillText(lang, rx + fw + gap, ry + 1 * scale);
      ctx.letterSpacing = '0px';
      ctx.shadowBlur = 0;
      ctx.shadowColor = 'transparent';
      break;
    }
  }
  // England marker
  const en = words[0]?.hops[0];
  if (en) {
    const [x, y] = px(view, en.lat, en.lon);
    ctx.strokeStyle = BONE;
    ctx.lineWidth = 1.2 * scale;
    ctx.beginPath(); ctx.arc(x, y, 6 * scale, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
  if (!framed) return;
  chartFrame(ctx, view, box, scale);
}

function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.strokeStyle = BONE;
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath(); ctx.arc(x + 7 * s, y, 7 * s, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = BONE;
  ctx.beginPath(); ctx.arc(x + 7 * s, y, 2.6 * s, 0, Math.PI * 2); ctx.fill();
  ctx.font = `500 ${15 * s}px ${POSTER_FONTS.serif}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('Babel Atlas', x + 22 * s, y + 1); // Phase 3 visual item 7: capitalised as on the page
}

function drawLegend(ctx: CanvasRenderingContext2D, words: ResolvedWord[], x: number, y: number, maxW: number, s: number): number {
  const { stats: st } = originStats(words);
  ctx.textBaseline = 'middle';
  // stats line: every family, wrapping onto more lines when needed (they always add up to 100)
  let cx = x;
  for (const [i, it] of st.entries()) {
    const part1 = `${it.pct}%`;
    const part2 = ` ${it.label}`;
    let sep = i > 0 ? '  ·  ' : '';
    ctx.font = `400 ${18 * s}px ${POSTER_FONTS.sans}`;
    let w0 = ctx.measureText(sep).width;
    ctx.font = `600 ${18 * s}px ${POSTER_FONTS.sans}`;
    const w1 = ctx.measureText(part1).width;
    ctx.font = `400 ${18 * s}px ${POSTER_FONTS.sans}`;
    const w2 = ctx.measureText(part2).width;
    if (cx + w0 + w1 + w2 > x + maxW && cx > x) {
      cx = x;
      y += 28 * s;
      sep = '';
      w0 = 0;
    }
    ctx.fillStyle = BONE3;
    ctx.fillText(sep, cx, y);
    cx += w0;
    ctx.font = `600 ${18 * s}px ${POSTER_FONTS.sans}`;
    ctx.fillStyle = textInk(familyColor(it.family));
    ctx.fillText(part1, cx, y);
    cx += w1;
    ctx.font = `400 ${18 * s}px ${POSTER_FONTS.sans}`;
    ctx.fillStyle = BONE2;
    ctx.fillText(part2, cx, y);
    cx += w2;
  }
  // legend row
  y += 34 * s;
  cx = x;
  ctx.font = `400 ${13 * s}px ${POSTER_FONTS.sans}`;
  const fams = [...new Set(st.map((t) => t.family))];
  const items: { label: string; draw: (x: number) => void }[] = fams.map((f) => ({
    label: familyLabel(f),
    draw: (px0: number) => {
      ctx.fillStyle = familyColor(f);
      ctx.beginPath(); ctx.arc(px0 + 4 * s, y, 4 * s, 0, Math.PI * 2); ctx.fill();
    },
  }));
  items.push(
    { label: 'inherited', draw: (px0) => { ctx.strokeStyle = BONE2; ctx.lineWidth = 1.5 * s; ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(px0, y); ctx.lineTo(px0 + 18 * s, y); ctx.stroke(); } },
    { label: 'borrowed', draw: (px0) => { ctx.strokeStyle = BONE2; ctx.lineWidth = 1.5 * s; ctx.setLineDash([4 * s, 3 * s]); ctx.beginPath(); ctx.moveTo(px0, y); ctx.lineTo(px0 + 18 * s, y); ctx.stroke(); ctx.setLineDash([]); } },
    // Phase 3: every line style About describes, in its words
    { label: 'uncertain ? or modelled on', draw: (px0) => { ctx.strokeStyle = BONE2; ctx.globalAlpha = 0.45; ctx.lineWidth = 1.5 * s; ctx.setLineDash([4 * s, 3 * s]); ctx.beginPath(); ctx.moveTo(px0, y); ctx.lineTo(px0 + 18 * s, y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; } },
    { label: 'ultimately', draw: (px0) => { ctx.strokeStyle = BONE2; ctx.lineWidth = 1.5 * s; ctx.setLineDash([1.2 * s, 3.5 * s]); ctx.beginPath(); ctx.moveTo(px0, y); ctx.lineTo(px0 + 18 * s, y); ctx.stroke(); ctx.setLineDash([]); } },
  );
  // Phase 3 item 4: lines are filled greedily, then the last line never holds one item alone (one moves down)
  const iconOf = (it: { label: string }) => (['inherited', 'borrowed', 'ultimately', 'uncertain ? or modelled on'].includes(it.label) ? 18 * s : 8 * s);
  const widths = items.map((it) => iconOf(it) + 7 * s + ctx.measureText(it.label).width);
  const lineOf: number[] = [];
  for (let k = 0, lx = 0, ln = 0; k < items.length; k++) { if (lx > 0 && lx + widths[k] > maxW) { ln++; lx = 0; } lineOf.push(ln); lx += widths[k] + 20 * s; }
  const last = lineOf[lineOf.length - 1];
  if (last > 0 && lineOf.filter((l) => l === last).length === 1 && lineOf.filter((l) => l === last - 1).length > 2) lineOf[lineOf.lastIndexOf(last - 1)] = last;
  for (const [k, it] of items.entries()) {
    const iconW = iconOf(it);
    const w = widths[k];
    if (k > 0 && lineOf[k] !== lineOf[k - 1]) { cx = x; y += 24 * s; }
    it.draw(cx);
    ctx.fillStyle = BONE2;
    ctx.fillText(it.label, cx + iconW + 7 * s, y);
    cx += w + 20 * s;
  }
  return y;
}

const CREDIT = 'Etymology as recorded in Wiktionary (contributors, CC BY-SA 4.0). Places and dates approximate; some paths are uncertain.';

function background(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, H);
  // a barely-there warm lift in the middle (item G: no cyan)
  const g = ctx.createRadialGradient(W * 0.6, H * 0.45, 0, W * 0.6, H * 0.45, Math.max(W, H) * 0.8);
  g.addColorStop(0, 'rgba(255,196,107,0.035)');
  g.addColorStop(1, 'rgba(5,6,10,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

/** Draws a poster for the sentence into a new canvas. */
export async function renderPoster(input: PosterInput, size: PosterSize): Promise<HTMLCanvasElement> {
  const [W, H] = POSTER_DIMS[size];
  const [land] = await Promise.all([loadLand(), ensureFonts()]);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  background(ctx, W, H);
  const { words, tokens } = input;
  const parts = sentenceParts(words, tokens);

  if (size === 'tall') {
    const M = 72;
    drawMark(ctx, M, M, 1.2);
    ctx.font = `400 ${13}px ${POSTER_FONTS.mono}`;
    ctx.fillStyle = BONE3;
    ctx.textAlign = 'right';
    ctx.fillText('WHERE THESE WORDS CAME FROM', W - M, M + 1);
    ctx.textAlign = 'left';
    // sentence: shrink to fit at most 4 lines
    // Phase 3: the whole-world map has a fixed height, so the sentence takes the room left over (up to 112 px)
    const mapH = ((W - 2 * M - 20) / (2 * EE_X)) * 2 * EE_Y + 20;
    let fs = 112;
    let lines = [] as ReturnType<typeof wrapWords>;
    for (; fs >= 34; fs -= 4) {
      ctx.font = `300 ${fs}px ${POSTER_FONTS.serif}`;
      lines = wrapWords(ctx, parts, W - 2 * M);
      const bottom = M + 70 + fs * 0.8 + (lines.length - 1) * fs * 1.08 + 10;
      if (lines.length <= 4 && bottom + mapH + 60 + 230 <= H) break;
    }
    let y = M + 70 + fs * 0.8;
    ctx.textBaseline = 'alphabetic';
    for (const line of lines) {
      for (const p of line) { ctx.fillStyle = p.color; ctx.fillText(p.text, M + p.x, y); }
      y += fs * 1.08;
    }
    const mapTop = y + 10;
    const mapBox = { x: M, y: mapTop, w: W - 2 * M, h: H - mapTop - 230 };
    drawMap(ctx, land, words, mapBox, 1.2);
    drawLegend(ctx, words, M, mapBox.y + mapBox.h + 48, W - 2 * M, 1.15);
    ctx.font = `400 13px ${POSTER_FONTS.sans}`;
    ctx.fillStyle = BONE3;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(CREDIT, M, H - M + 18);
  } else {
    const M = 48;
    const leftW = 400;
    drawMark(ctx, M, M, 1);
    let fs = 50;
    let lines = [] as ReturnType<typeof wrapWords>;
    for (; fs >= 24; fs -= 2) {
      ctx.font = `300 ${fs}px ${POSTER_FONTS.serif}`;
      lines = wrapWords(ctx, parts, leftW);
      if (lines.length * fs * 1.08 <= 260) break;
    }
    let y = M + 60 + fs * 0.8;
    ctx.textBaseline = 'alphabetic';
    for (const line of lines) {
      for (const p of line) { ctx.fillStyle = p.color; ctx.fillText(p.text, M + p.x, y); }
      y += fs * 1.08;
    }
    drawLegend(ctx, words, M, Math.max(y + 18, 430), leftW, 0.85);
    ctx.font = `400 11px ${POSTER_FONTS.sans}`;
    ctx.fillStyle = BONE3;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('Etymology as recorded in Wiktionary (contributors, CC BY-SA 4.0).', M, H - M + 14);
    ctx.fillText('Places and dates approximate; some paths are uncertain.', M, H - M + 30);
    const mapBox = { x: M + leftW + 40, y: M, w: W - (M + leftW + 40) - M, h: H - 2 * M };
    drawMap(ctx, land, words, mapBox, 0.9);
  }
  // faint accent line in the time colours
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, NOW);
  g.addColorStop(1, DEEP);
  ctx.fillStyle = g;
  ctx.globalAlpha = 0.6;
  ctx.fillRect(0, H - 3, W, 3);
  ctx.globalAlpha = 1;
  return c;
}

export function posterFileName(sentence: string, size: PosterSize): string {
  const slug = sentence.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 48).replace(/^-+|-+$/g, '') || 'sentence';
  return `babel-atlas-${slug}-${size === 'tall' ? '1200x1500' : '1200x630'}.png`;
}

export function canvasToBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** The one generic social preview image (public/og.png): title, tagline and an example map. */
export async function renderOgImage(input: PosterInput): Promise<HTMLCanvasElement> {
  const W = 1200, H = 630, M = 56;
  const [land] = await Promise.all([loadLand(), ensureFonts()]);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  background(ctx, W, H);
  drawMap(ctx, land, input.words, { x: 470, y: 40, w: W - 470 - 40, h: H - 80 }, 0.95);
  const fade = ctx.createLinearGradient(440, 0, 640, 0);
  fade.addColorStop(0, 'rgba(5,6,10,1)');
  fade.addColorStop(1, 'rgba(5,6,10,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(440, 0, 200, H);
  drawMark(ctx, M, M, 1.1);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = BONE;
  ctx.font = `300 84px ${POSTER_FONTS.serif}`;
  ctx.fillText('Every word', M, 250);
  ctx.font = `italic 300 84px ${POSTER_FONTS.serif}`;
  ctx.fillText('has travelled.', M, 336);
  ctx.font = `400 22px ${POSTER_FONTS.sans}`;
  ctx.fillStyle = BONE2;
  ctx.fillText('Type a sentence. Watch each word journey back', M, 410);
  ctx.fillText('through time, as recorded in Wiktionary.', M, 440);
  ctx.font = `400 12px ${POSTER_FONTS.sans}`;
  ctx.fillStyle = BONE3;
  ctx.fillText('Etymology as recorded in Wiktionary (CC BY-SA 4.0); places and dates approximate; some paths uncertain', M, H - M + 10);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, NOW);
  g.addColorStop(1, DEEP);
  ctx.fillStyle = g;
  ctx.globalAlpha = 0.6;
  ctx.fillRect(0, H - 3, W, 3);
  ctx.globalAlpha = 1;
  return c;
}
