import type { Page } from '@playwright/test';

/**
 * Phase 2 item 18: WCAG AA contrast for every piece of visible text on the page as it stands.
 * For each element with its own text, the text colour (with its alpha and every ancestor's opacity) is
 * blended over the nearest background colour behind it (ancestors' backgrounds, else the page ink), and the
 * contrast ratio must be at least 4.5:1. Text drawn over the globe is measured against the page ink, which
 * is what the sea and the night side are made of; labels on the map carry their own dark backing.
 */
export function contrastScan(min: number): string[] {
  {
    const parse = (s: string): number[] => {
      const m = s.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 0];
      const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0], p[1], p[2], p[3] ?? 1];
    };
    const lin = (c: number) => {
      c /= 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    const over = (fg: number[], a: number, bg: number[]) => [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
    const PAGE = [5, 6, 10];
    const bad: string[] = [];
    const seen = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent || !n.textContent.trim()) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      if (el.closest('[aria-hidden="true"]:not(.labels), [hidden], .sr-only, .visually-hidden, script, style, noscript')) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden') continue;
      // cumulative opacity and the backgrounds behind, nearest first
      let alpha = 1;
      const bgs: number[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const s = getComputedStyle(e);
        alpha *= Number(s.opacity);
        const b = parse(s.backgroundColor);
        if (b[3] > 0) bgs.push(b);
      }
      if (alpha < 0.05) continue; // faded out (mid-transition or switched off): not readable text
      let bg = PAGE;
      for (const b of bgs.reverse()) bg = over(b, b[3], bg);
      const fgc = parse(cs.color);
      const fg = over(fgc, fgc[3] * alpha, bg);
      const L1 = lum(fg);
      const L2 = lum(bg);
      const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      if (ratio < min) {
        const id = el.id ? '#' + el.id : '';
        const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '';
        bad.push(`${el.tagName.toLowerCase()}${id}${cls} "${n.textContent.trim().slice(0, 30)}" ${ratio.toFixed(2)}:1`);
      }
    }
    return bad;
  }
}

/**
 * Text that stays below the limit. The page is measured twice, 0.3 s apart, and only text that fails both
 * times with the same contrast is reported: a label fading in or out (as flight labels do for a moment, and
 * near the globe's edge) changes between the two readings and is not settled text.
 */
export async function lowContrast(page: Page, min = 4.5): Promise<string[]> {
  const first = new Set(await page.evaluate(contrastScan, min));
  await page.waitForTimeout(300);
  return (await page.evaluate(contrastScan, min)).filter((x) => first.has(x));
}
