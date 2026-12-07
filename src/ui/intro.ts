/**
 * Example sentences; the landing page rotates through them. Everyday sentences (mostly Germanic, with
 * a French or Norse word or two) alternate with ones chosen for far-travelled words.
 */
export const EXAMPLES = [
  // the first visit always opens on this one (PLAN.md P2.3 item 7); later visits rotate, alternating
  // far-travelled sentences with ordinary ones
  'The admiral drank coffee and tea with sugar on a sofa',
  'I went to the shop and bought some bread and milk',
  'A shy kangaroo ate chocolate and tomatoes in the kindergarten',
  'She was happy to see her old friends again',
  'Our robot wore pyjamas and drank whisky in the jungle',
  'We sat by the window and watched the rain fall on the street',
  'Philosophy and algebra were born under the same stars',
  'My sister bought a new coat and a pair of boots in town',
];

const KEY = 'babel-atlas:example';

/** Picks the next example (remembered across visits so a returning visitor sees a new one). */
export function nextExample(): string {
  let i = 0;
  try {
    const last = localStorage.getItem(KEY);
    i = (last === null ? 0 : (Number(last) + 1) % EXAMPLES.length) || 0;
    localStorage.setItem(KEY, String(i));
  } catch {
    i = Math.floor(Math.random() * EXAMPLES.length);
  }
  return EXAMPLES[i];
}

/** Title/lede reveal. The text itself is in index.html so it paints before any script runs. */
export function revealIntro(): void {
  requestAnimationFrame(() => document.body.classList.add('is-ready'));
}
