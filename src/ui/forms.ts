import type { Hop } from '../data/types';

/**
 * Phase 2 item 17: how an old word form is written on screen.
 * - Subscript and superscript digits in reconstructions (*h₂enk-, *bʰer-) are drawn as small digits of
 *   the page's own font (<sub>, <sup>), so they never fall back to a different typeface or an empty box.
 * - Forms in rare scripts (cuneiform, Old Persian, Phoenician, Gothic, Old Italic, Brahmi…) show their Latin
 *   transliteration first; the native form follows only if this device has a font that can draw it.
 */
export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

const SUB = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₔₕₖₗₘₙₚₛₜ';
const SUB_PLAIN = '0123456789+-=()aeoxəhklmnpst';
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿ';
const SUP_PLAIN = '0123456789+-=()in';

/**
 * Phase 3 review B10: Greek forms are shown in their plain polytonic spelling: the dictionary's vowel-length
 * marks (breve, macron: Μᾰρῐ́ᾱ, κῐθᾰ́ρᾱ) are a scholar's aid that most fonts draw as stray marks and gaps.
 */
export function plainGreek(form: string): string {
  if (!/[Ͱ-Ͽἀ-῿]/.test(form)) return form;
  return form.normalize('NFD').replace(/[̄̆]/g, '').normalize('NFC');
}

/** Escaped HTML for a form, with sub/superscript characters as <sub>/<sup> of ordinary ones. */
export function formHtml(form: string): string {
  let out = '';
  for (const ch of plainGreek(form)) {
    const i = SUB.indexOf(ch);
    const j = SUP.indexOf(ch);
    if (i >= 0) out += `<sub>${esc([...SUB_PLAIN][i])}</sub>`;
    else if (j >= 0) out += `<sup>${esc([...SUP_PLAIN][j])}</sup>`;
    else out += esc(ch);
  }
  return out;
}

const RARE = /[\u{10000}-\u{1FFFF}]/u;
const canDrawCache = new Map<string, boolean>();

/**
 * Can this device draw the characters of `s` with a real glyph (not an empty box)? Each character is
 * drawn on a small canvas and compared with a character no font has (U+10FFFD): identical pixels mean
 * the browser could only draw its "missing glyph" box.
 */
export function canDraw(s: string): boolean {
  const chars = [...new Set([...s].filter((c) => RARE.test(c)))];
  if (!chars.length) return true;
  const key = chars.join('');
  const hit = canDrawCache.get(key);
  if (hit !== undefined) return hit;
  let ok = true;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return true;
    g.font = '28px serif';
    g.textBaseline = 'middle';
    const draw = (t: string) => {
      g.clearRect(0, 0, 40, 40);
      g.fillText(t, 4, 20);
      return g.getImageData(0, 0, 40, 40).data;
    };
    const missing = draw('\u{10FFFD}');
    // review B10: Chromium draws a missing character as a box with its code in hex digits inside, which differs
    // from the U+10FFFD box (other digits): a glyph whose ink is a closed rectangle frame is such a box
    const framed = (d: Uint8ClampedArray) => {
      const on = (x: number, y: number) => d[(y * 40 + x) * 4 + 3] > 60;
      let x0 = 40, y0 = 40, x1 = -1, y1 = -1;
      for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (on(x, y)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (x1 - x0 < 8 || y1 - y0 < 8) return false;
      const row = (y: number) => { let n = 0; for (let x = x0; x <= x1; x++) if (on(x, y) || on(x, Math.min(39, y + 1)) || on(x, Math.max(0, y - 1))) n++; return n / (x1 - x0 + 1); };
      const col = (x: number) => { let n = 0; for (let y = y0; y <= y1; y++) if (on(x, y) || on(Math.min(39, x + 1), y) || on(Math.max(0, x - 1), y)) n++; return n / (y1 - y0 + 1); };
      return row(y0) > 0.85 && row(y1) > 0.85 && col(x0) > 0.85 && col(x1) > 0.85;
    };
    for (const ch of chars) {
      const d = draw(ch);
      let same = true;
      for (let i = 3; i < d.length; i += 4) if (d[i] !== missing[i]) { same = false; break; }
      let blank = true;
      for (let i = 3; i < d.length; i += 4) if (d[i]) { blank = false; break; }
      if (same || blank || framed(d)) { ok = false; break; }
    }
  } catch {
    ok = false;
  }
  canDrawCache.set(key, ok);
  return ok;
}

/** A hop's form as HTML: the transliteration first for rare scripts, then the native form if it can be drawn. */
export function hopFormHtml(h: Pick<Hop, 'form' | 'tr'>, native = true): string {
  if (!h.tr) return RARE.test(h.form) && !canDraw(h.form) ? '<span class="form-missing">(form in an ancient script)</span>' : formHtml(h.form);
  // (review B10: map labels pass native = false: at label size the old scripts (Brahmi) read as stray marks
  // beside the transliteration; the word card shows them, when the device can draw them)
  return formHtml(h.tr) + (native && canDraw(h.form) ? ` <span class="form-native" lang="und">${esc(h.form)}</span>` : '');
}

/** Plain text of a hop's form for places that cannot hold markup (canvas posters, aria labels). */
export function hopFormText(h: Pick<Hop, 'form' | 'tr'>): string {
  return h.tr ?? plainGreek(h.form);
}

/** Raised modifier letters in reconstructions (*bʰer-, *kʷo-, *dʲ) and their ordinary letters. */
const MOD = 'ʰʷʲʱʳʸˠˤ';
const MOD_PLAIN = 'hwjɦryɣʕ';

/** A form split into runs of ordinary (0), raised (1) and lowered (-1) characters, for drawing on a canvas. */
export function formRuns(form: string): { t: string; k: -1 | 0 | 1 }[] {
  const runs: { t: string; k: -1 | 0 | 1 }[] = [];
  for (const ch of plainGreek(form)) {
    const i = SUB.indexOf(ch);
    const j = SUP.indexOf(ch);
    const m = MOD.indexOf(ch);
    const [t, k]: [string, -1 | 0 | 1] = i >= 0 ? [[...SUB_PLAIN][i], -1] : j >= 0 ? [[...SUP_PLAIN][j], 1] : m >= 0 ? [[...MOD_PLAIN][m], 1] : [ch, 0];
    const last = runs[runs.length - 1];
    if (last && last.k === k) last.t += t;
    else runs.push({ t, k });
  }
  return runs;
}

/** Right-to-left scripts (Hebrew, Arabic, Syriac…), and any script that should not be slanted like Latin italic. */
export const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
export const NO_ITALIC = /[֐-ࣿיִ-﷿ﹰ-﻿ऀ-෿฀-࿿ᄀ-ᇿ　-鿿가-힯\u{10000}-\u{1FFFF}]/u;
