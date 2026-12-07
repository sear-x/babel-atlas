import { MAX_CHARS } from '../data/tokenize';

/**
 * Sentence <-> URL hash, e.g. "#s=The+admiral+drank+coffee". Readable, and safe for any Unicode.
 * Phase 3 review: the meanings a visitor picked in the word card travel too, as token.meaning pairs
 * ("&m=3.1,7.0": token 3 shows its second meaning), so a friend opening the link sees the same atlas.
 */
export function encodeSentence(sentence: string, meanings?: Map<number, number>): string {
  const clean = sentence.replace(/\s+/g, ' ').trim().slice(0, MAX_CHARS);
  const m = meanings && meanings.size ? '&m=' + [...meanings].sort((a, b) => a[0] - b[0]).map(([t, k]) => `${t}.${k}`).join(',') : '';
  return '#s=' + encodeURIComponent(clean).replace(/%20/g, '+') + m;
}

/** The picked meanings in a link (token -> meaning index); bad values are ignored. */
export function decodeMeanings(hash: string): Map<number, number> {
  const out = new Map<number, number>();
  const m = /[#&]m=([^&]{1,400})/.exec(hash);
  if (!m) return out;
  for (const pair of m[1].split(',')) {
    const p = /^(\d{1,3})\.(\d{1,2})$/.exec(pair);
    if (p) out.set(Number(p[1]), Number(p[2]));
  }
  return out;
}

export function decodeSentence(hash: string): string | null {
  const m = /^#?s=([^&]*)/.exec(hash);
  if (!m) return null;
  try {
    const s = decodeURIComponent(m[1].replace(/\+/g, '%20')).replace(/[\u0000-\u001f]/g, ' ').trim();
    return s ? s.slice(0, MAX_CHARS) : null;
  } catch {
    return null;
  }
}

/**
 * Phase 2 item 14: the public address comes from one build setting, VITE_PUBLIC_URL (for example
 * "https://sear-x.github.io/babel-atlas/", set for production builds in .env.production). Unset (the dev
 * server), there is no address worth sharing: Copy link is hidden and Share sends the image instead.
 */
export const PUBLIC_URL: string | null = (() => {
  const u = (import.meta.env.VITE_PUBLIC_URL as string | undefined)?.trim();
  return u ? (u.endsWith('/') ? u : u + '/') : null;
})();

/** The share link for a sentence, or null when no public address is set. */
export function shareUrl(sentence: string, base: string | null = PUBLIC_URL, meanings?: Map<number, number>): string | null {
  return base ? base + encodeSentence(sentence, meanings) : null;
}
