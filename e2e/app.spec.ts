import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { lowContrast } from './contrast';

const SHOTS = 'docs/screens/';
mkdirSync(SHOTS, { recursive: true });
const enc = (s: string) => '#s=' + encodeURIComponent(s).replace(/%20/g, '+');
const ADMIRAL = 'The admiral drank coffee and tea with sugar on a sofa';
const DESKTOP = { width: 1440, height: 900 };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

/** Collects console errors and page errors; tests fail if any appear. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
  return errors;
}

async function waitPlaying(page: Page) {
  await page.waitForSelector('body[data-phase="migrate"], body[data-phase="lift"]', { timeout: 20_000 });
}
async function skipToAtlas(page: Page) {
  await page.click('#skip-btn');
  await page.waitForSelector('body[data-state="atlas"]');
  await page.waitForTimeout(1800); // camera settles
}

test('desktop: landing waits for the visitor; new sentence interrupts; unknown words get a friendly note', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?quality=high');
  // review round 3: no auto-play. The title and the text box stay, usable from the first second.
  await page.waitForTimeout(400);
  await expect(page.locator('#sentence')).toBeVisible();
  await expect(page.locator('#sentence')).toBeEditable();
  await page.waitForTimeout(5000);
  expect(await page.evaluate(() => [document.body.dataset.phase, document.body.dataset.state])).toEqual(['idle', 'intro']);
  await expect(page.locator('#title')).toBeVisible();
  // the example in the box is shown from its start (E4)
  const start = await page.evaluate(() => {
    const i = document.getElementById('sentence') as HTMLInputElement;
    return [i.value.length > 0, i.scrollLeft, i.selectionStart];
  });
  expect(start).toEqual([true, 0, 0]);
  await page.focus('#sentence');
  await page.keyboard.press('End');
  await page.keyboard.type(' and a cat');
  expect(await page.inputValue('#sentence')).toMatch(/ and a cat$/);
  await page.screenshot({ path: SHOTS + 'e2e-desktop-landing-typed.png' });

  // Trace plays; "New sentence" stays reachable during the flight and interrupts it (B2)
  await page.fill('#sentence', 'I went to the shop and bought some bread and milk');
  await page.keyboard.press('Enter');
  await waitPlaying(page);
  await page.waitForTimeout(1500);
  await expect(page.locator('#new-btn')).toBeVisible();
  await page.click('#new-btn');
  await expect(page.locator('#sentence')).toBeVisible();
  await page.fill('#sentence', 'Tea with sugar');
  await page.keyboard.press('Enter');
  await waitPlaying(page);
  // the band shows each word as its own piece, so compare without spaces
  await expect(page.locator('#sentence-line')).toContainText(/Tea\s*with\s*sugar/);

  // every word unknown: no flight, a friendly note with examples, never "100% Unknown origin" (B4)
  await page.click('#new-btn');
  await page.fill('#sentence', 'asdf qwerty');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => document.body.dataset.phase)).toBe('idle');
  await expect(page.locator('#hint')).toContainText('None of these words are in our data');
  expect(await page.locator('#hint .chip').count()).toBeGreaterThan(0);
  expect(await page.locator('body').innerText()).not.toMatch(/100%\s*Unknown/);
  expect(errors).toEqual([]);
  await ctx.close();
});

/** Title and subtitle fully shown (their own opacity and the landing block's), within `ms`. */
async function titleReadable(page: Page, ms = 1500) {
  await page.waitForFunction(
    () =>
      document.body.dataset.state === 'intro' &&
      ['#title', '.lede', '#intro'].every((s) => Number(getComputedStyle(document.querySelector(s)!).opacity) > 0.9),
    undefined,
    { timeout: ms },
  );
}
async function playToAtlas(page: Page, s = 'I went to the shop') {
  await page.goto('/?quality=medium' + enc(s));
  await waitPlaying(page);
  await skipToAtlas(page);
}

test('review round 4: the title is readable on first load and after every route back to the landing', async ({ browser }) => {
  for (const opts of [{ viewport: DESKTOP }, PHONE]) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    // fresh load: readable within about 1 s of the page starting to load
    await page.goto('/?quality=medium');
    await titleReadable(page, 1500);
    expect(await page.evaluate(() => performance.now())).toBeLessThan(1500);

    // browser Back from a played sentence
    await page.goto('/?quality=medium');
    await page.goto('/?quality=medium' + enc('I went to the shop'));
    await waitPlaying(page);
    await skipToAtlas(page);
    await page.goBack();
    await titleReadable(page);

    // the link's #s=… removed by hand
    await playToAtlas(page);
    await page.evaluate(() => (location.hash = ''));
    await titleReadable(page);

    // the logo ("start over")
    await playToAtlas(page);
    await page.click('.mark');
    await titleReadable(page);

    // "Try another"
    await playToAtlas(page);
    await page.click('#again-btn');
    await titleReadable(page);

    // "New sentence" on the results: back to the start screen with the sentence in the box, ready to type over
    await playToAtlas(page);
    await page.click('#new-btn');
    expect(await page.evaluate(() => document.body.dataset.state)).toBe('intro');
    expect(await page.inputValue('#sentence')).toBe('I went to the shop');
    await expect(page.locator('#sentence')).toBeFocused();
    await titleReadable(page);

    // a sentence with no known words: back on the landing with a note, title still there
    await page.fill('#sentence', 'asdf qwerty');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#hint .chip');
    await titleReadable(page);
    if (opts === PHONE) await page.screenshot({ path: SHOTS + 'r4-landing-after-unknown-390.png' });
    else await page.screenshot({ path: SHOTS + 'r4-landing-after-unknown-1440.png' });
    expect(errors).toEqual([]);
    await ctx.close();
  }
});

test('Milestone 1: a globe-spanning sentence stays on the globe, with the hint to turn it; there is no flat map', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await playToAtlas(page, 'A shy kangaroo ate chocolate and tomatoes in the kindergarten');
  await page.waitForTimeout(1200);
  // no switch, no flat state
  await expect(page.locator('#atlas-view')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.dataset.view)).toBeUndefined();
  // Mexico and Australia cannot both face the viewer: the page says the globe can be turned
  await expect(page.locator('#drag-hint')).toBeVisible();
  // the second statistics line says how the words came into English
  await expect(page.locator('#atlas-entry')).toContainText('inherited from Old English');
  // dragging turns the globe
  await page.mouse.move(1100, 450);
  await page.mouse.down();
  await page.mouse.move(900, 440, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  // a word card turns the globe to that word's route: only that word's label stays, and the hint goes
  await page.click('#atlas-sentence button[data-w="4"]');
  await page.waitForTimeout(1800);
  const card = await page.evaluate(() => [...document.querySelectorAll('.hop-label')].filter((e) => Number((e as HTMLElement).style.opacity || 0) > 0.05).map((e) => e.textContent));
  expect(card.length).toBe(1);
  expect(card[0]).toMatch(/Nahuatl/);
  await expect(page.locator('#drag-hint')).toBeHidden();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('desktop: plays a sentence, skips to the atlas, opens a word card', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?quality=high' + enc(ADMIRAL));
  await waitPlaying(page);
  await page.waitForTimeout(9000);
  await page.screenshot({ path: SHOTS + 'e2e-desktop-playing.png' });
  expect(await lowContrast(page), 'text below 4.5:1 during the flight').toEqual([]);
  // pause, then scrub with the keyboard: End jumps to the deepest time, Home back to today
  await page.click('#pause-btn');
  const yearBefore = (await page.textContent('#year-num')) + ' ' + (await page.textContent('#year-era'));
  await page.focus('#track');
  await page.keyboard.press('End');
  await page.waitForTimeout(300);
  const yearEnd = (await page.textContent('#year-num')) + ' ' + (await page.textContent('#year-era'));
  await page.keyboard.press('Home');
  await page.waitForTimeout(300);
  const yearHome = (await page.textContent('#year-num')) + ' ' + (await page.textContent('#year-era'));
  console.log(`timeline (paused): ${yearBefore} → End → ${yearEnd} → Home → ${yearHome}`);
  expect(yearEnd).toContain('BCE');
  expect(yearHome.trim()).toBe('today');
  expect(await page.evaluate(() => document.body.dataset.phase)).toBe('migrate');
  await page.click('#pause-btn');
  await skipToAtlas(page);
  await expect(page.locator('#atlas-stats')).toContainText('%');
  // programmatic focus goes to the results section, not the first word, so no focus box shows (E5)
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('atlas');
  expect(await page.evaluate(() => document.querySelectorAll('#atlas-sentence button:focus-visible').length)).toBe(0);
  await expect(page.locator('#atlas-legend')).toContainText('borrowed');
  await expect(page.locator('.atlas__credit')).toContainText('Wiktionary');
  await page.screenshot({ path: SHOTS + 'e2e-desktop-atlas.png' });
  expect(await lowContrast(page), 'text below 4.5:1 on the atlas').toEqual([]);
  await page.click('#atlas-sentence button[data-w="1"]');
  await expect(page.locator('#wordcard')).toBeVisible();
  await expect(page.locator('#wc-link')).toHaveAttribute('href', /en\.wiktionary\.org\/wiki\/admiral#English/);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: SHOTS + 'e2e-desktop-wordcard.png' });
  expect(await lowContrast(page), 'text below 4.5:1 with a word card open (other words dimmed)').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.locator('#wordcard')).toBeHidden();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('phone: landing, playing, atlas, word card', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  let page = await ctx.newPage();
  let errors = watchErrors(page);
  await page.goto('/?noplay');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: SHOTS + 'e2e-phone-landing.png' });
  expect(await lowContrast(page), 'text below 4.5:1 on the landing').toEqual([]);
  expect(errors).toEqual([]);
  await page.close();
  page = await ctx.newPage();
  errors = watchErrors(page);
  await page.goto('/' + enc(ADMIRAL));
  await waitPlaying(page);
  await page.waitForTimeout(9000);
  await page.screenshot({ path: SHOTS + 'e2e-phone-playing.png' });
  await page.tap('#skip-btn');
  await page.waitForSelector('body[data-state="atlas"]');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: SHOTS + 'e2e-phone-atlas.png' });
  await page.tap('#atlas-sentence button[data-w="3"]');
  await expect(page.locator('#wordcard')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: SHOTS + 'e2e-phone-wordcard.png' });
  expect(await lowContrast(page), 'text below 4.5:1 on the phone word card').toEqual([]);
  // Phase 2 item 19: "About & sources" fits at 390 px, and the dialog fits the width and scrolls to its end
  const about = page.getByRole('button', { name: /About/ }).first();
  const ab = await about.evaluate((b) => ({ right: b.getBoundingClientRect().right, over: b.scrollWidth - b.clientWidth }));
  expect(ab.right).toBeLessThanOrEqual(390);
  expect(ab.over).toBeLessThanOrEqual(0);
  await about.tap();
  await page.waitForTimeout(800);
  const dlg = await page.evaluate(() => {
    const d = document.querySelector('.about') as HTMLElement;
    const r = d.getBoundingClientRect();
    d.scrollTop = d.scrollHeight;
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, scrolls: getComputedStyle(d).overflowY, end: Math.abs(d.scrollTop + d.clientHeight - d.scrollHeight) < 2 };
  });
  expect(dlg.left).toBeGreaterThanOrEqual(0);
  expect(dlg.right).toBeLessThanOrEqual(390);
  expect(dlg.bottom).toBeLessThanOrEqual(844);
  expect(dlg.end).toBe(true);
  await page.waitForTimeout(300);
  expect(await lowContrast(page), 'text below 4.5:1 in the About dialog').toEqual([]);
  await page.keyboard.press('Escape');
  const tier = await page.evaluate(() => [...document.body.classList].find((c) => c.startsWith('tier-')));
  console.log(`phone emulation quality tier: ${tier}`);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('reduced motion: goes straight to the atlas, no flight, no camera travel', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    (window as unknown as { __phases: string[] }).__phases = [];
    new MutationObserver(() => {
      const p = document.body?.dataset.phase;
      const arr = (window as unknown as { __phases: string[] }).__phases;
      if (p && arr[arr.length - 1] !== p) arr.push(p);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-phase'] });
  });
  await page.goto('/' + enc(ADMIRAL));
  await page.waitForSelector('body[data-state="atlas"]', { timeout: 15_000 });
  const phases = await page.evaluate(() => (window as unknown as { __phases: string[] }).__phases);
  console.log(`reduced-motion phases: ${phases.join(' → ')}`);
  expect(phases).not.toContain('lift');
  expect(phases).not.toContain('migrate');
  expect(await page.isHidden('#timeline')).toBe(true);
  await page.waitForTimeout(1000);
  // the globe must be still: two frames 600 ms apart differ only by film grain/twinkle, not by rotation
  const a = await page.screenshot();
  await page.waitForTimeout(600);
  const b = await page.screenshot();
  const diff = await page.evaluate(async ([x, y]) => {
    const load = (s: string) =>
      new Promise<ImageData>((res) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.width;
          c.height = img.height;
          const g = c.getContext('2d')!;
          g.drawImage(img, 0, 0);
          res(g.getImageData(0, 0, c.width, c.height));
        };
        img.src = 'data:image/png;base64,' + s;
      });
    const [p, q] = await Promise.all([load(x), load(y)]);
    let big = 0;
    for (let i = 0; i < p.data.length; i += 4) if (Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]) > 60) big++;
    return big / (p.data.length / 4);
  }, [a.toString('base64'), b.toString('base64')]);
  console.log(`reduced motion: share of pixels that changed a lot in 600 ms = ${(diff * 100).toFixed(3)}%`);
  expect(diff).toBeLessThan(0.01);
  await page.screenshot({ path: SHOTS + 'e2e-reduced-motion-atlas.png' });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('no WebGL: the results are shown as text, without a globe, and say why', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?nogl' + enc(ADMIRAL));
  await page.waitForSelector('body[data-state="atlas"]', { timeout: 15_000 });
  await expect(page.locator('body')).toHaveClass(/no-webgl/);
  await expect(page.locator('#no-globe')).toContainText('The globe needs 3D graphics');
  await expect(page.locator('#gl')).toBeHidden();
  // the word cards still work
  await page.click('#atlas-sentence button[data-w="1"]');
  await expect(page.locator('#wordcard')).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: SHOTS + 'e2e-nogl-atlas.png' });
  expect(errors).toEqual([]);
  await ctx.close();
});

const loseContext = () => (ms: number | null) => {
  const c = document.getElementById('gl') as HTMLCanvasElement;
  const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext;
  const ext = gl.getExtension('WEBGL_lose_context')!;
  ext.loseContext();
  if (ms !== null) setTimeout(() => ext.restoreContext(), ms);
};

test('graphics lost and not given back: after a short wait the text results take over, never a black globe', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/' + enc(ADMIRAL));
  await waitPlaying(page);
  await page.evaluate(loseContext(), null);
  await expect(page.locator('#toast')).toContainText('3D graphics stopped');
  await page.waitForSelector('body.no-webgl[data-state="atlas"]', { timeout: 8_000 });
  await expect(page.locator('#atlas')).toBeVisible();
  await expect(page.locator('#timeline')).toBeHidden();
  await expect(page.locator('#no-globe')).toBeVisible();
  expect(errors.filter((e) => !/context lost/i.test(e))).toEqual([]);
  await ctx.close();
});

test('graphics lost and given back: the page reloads into the same sentence on the globe', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  await page.goto('/' + enc(ADMIRAL));
  await waitPlaying(page);
  const loaded = page.waitForEvent('load', { timeout: 10_000 });
  await page.evaluate(loseContext(), 300);
  await loaded;
  await waitPlaying(page);
  await expect(page.locator('body')).not.toHaveClass(/no-webgl/);
  expect(page.url()).toContain('admiral');
  await ctx.close();
});

test('unsupported browser: a plain message instead of a blank page (Phase 2 item 16)', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    delete (window as unknown as { DecompressionStream?: unknown }).DecompressionStream;
  });
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/is-unsupported/);
  await expect(page.locator('.unsupported')).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
  await ctx.close();
});

const SENTENCES = [
  'The admiral drank coffee and tea with sugar on a sofa',
  'A shy kangaroo ate chocolate and tomatoes in the kindergarten',
  'Our robot wore pyjamas and drank whisky in the jungle',
  'A guru in a canoe sold oranges after the hurricane',
  'Philosophy and algebra were born under the same stars',
  "I can't believe it's not butter!",
  "My 3 children's mice were running through the well-known garden",
  'Zxqv blorptastic Gandalf went to the café',
  'The tycoon sang karaoke after the tsunami, sending an emoji',
  'Shampoo, pyjamas, bungalows and jodhpurs came from India',
  'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo',
];

test('varied sentences: no crash, no word silently dropped', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const results: unknown[] = [];
  for (const s of SENTENCES) {
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto('/?quality=high' + enc(s));
    await waitPlaying(page);
    await page.waitForTimeout(1500);
    await skipToAtlas(page);
    const info = await page.evaluate(() => {
      const btns = [...document.querySelectorAll<HTMLButtonElement>('#atlas-sentence button[data-w]')];
      return {
        shown: document.getElementById('atlas-sentence')!.textContent,
        words: btns.map((b) => ({ w: b.textContent, unknown: b.classList.contains('is-unknown') })),
        hint: document.getElementById('hint')!.textContent,
      };
    });
    // every letter of the typed sentence must appear in a word button (numbers are allowed to be skipped);
    // the only exception is the documented 20-word cap
    const typedLetters = s.replace(/[^\p{L}]/gu, '').toLowerCase();
    const shownLetters = info.words.map((w) => w.w).join('').replace(/[^\p{L}]/gu, '').toLowerCase();
    const capped = (s.match(/\p{L}+/gu) || []).length > 20;
    if (capped) {
      expect(info.words.length).toBe(20);
      expect(typedLetters.startsWith(shownLetters)).toBe(true);
    } else {
      expect(shownLetters).toBe(typedLetters);
    }
    // open the card of every unknown word to be sure it says why
    const unknownNotes: string[] = [];
    for (const [i, w] of info.words.entries()) {
      if (!w.unknown) continue;
      await page.click(`#atlas-sentence button[data-w="${i}"]`);
      unknownNotes.push(`${w.w}: ${await page.textContent('#wc-note')}`);
      await page.keyboard.press('Escape');
    }
    results.push({ sentence: s, wordButtons: info.words.length, capped, unknown: info.words.filter((w) => w.unknown).map((w) => w.w), unknownNotes, consoleErrors: errors });
    expect(errors).toEqual([]);
    await page.close();
  }
  writeFileSync('docs/e2e-sentences.json', JSON.stringify(results, null, 2) + '\n');
  await ctx.close();
});

test('Milestone 1: tapping the marker after an ambiguous word shows its other meaning, without opening the card', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: DESKTOP });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await playToAtlas(page, 'Book a table and bring ten bucks');
  // the phrases chose: to reserve, and the dollar
  const book = page.locator('#atlas-sentence button[data-alt="0"]');
  await expect(book).toHaveAttribute('aria-label', /to reserve.*meaning 2 of 2/);
  await expect(page.locator('#atlas-sentence button[data-alt]')).toHaveCount(2); // Book, bucks
  const before = await page.locator('#atlas-stats').innerText();
  const colour = () => page.locator('#atlas-sentence button[data-w="0"]').evaluate((b) => getComputedStyle(b).color);
  const c0 = await colour();
  await book.click();
  await expect(page.locator('#toast')).toContainText('Book: a set of pages to read (1 of 2)');
  await page.waitForSelector('body[data-state="atlas"]');
  await expect(page.locator('#atlas-sentence button[data-alt="0"]')).toHaveAttribute('aria-label', /set of pages.*meaning 1 of 2/);
  await expect(page.locator('#wordcard')).toBeHidden();
  // the link carries the chosen meaning; the marker keeps the keyboard focus
  expect(page.url()).toMatch(/m=/);
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.alt)).toBe('0');
  // tapping again comes back round to the first choice
  await page.locator('#atlas-sentence button[data-alt="0"]').click();
  await expect(page.locator('#atlas-sentence button[data-alt="0"]')).toHaveAttribute('aria-label', /to reserve.*meaning 2 of 2/);
  expect(await colour()).toBe(c0);
  expect(await page.locator('#atlas-stats').innerText()).toBe(before);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('owner review: during the flight nothing fades over the headline sentence, and every word is at full brightness', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 920 } });
  const page = await ctx.newPage();
  await page.goto('/' + enc('Philosophy and algebra were born under the same stars'));
  await page.waitForSelector('body[data-phase="migrate"]', { timeout: 20_000 });
  await page.waitForTimeout(2500);
  const seen = await page.evaluate(() => {
    const line = document.getElementById('sentence-line')!;
    const words = [...line.querySelectorAll<HTMLElement>('.w')];
    // anything painted above the headline at the middle and at the top edge of each word, other than the word itself
    const covered = words.filter((w) => {
      const r = w.getBoundingClientRect();
      return [r.top + 2, r.top + r.height / 2].some((y) => {
        const el = document.elementFromPoint(r.left + r.width / 2, y);
        return !!el && !line.contains(el) && el.id !== 'gl' && getComputedStyle(el).pointerEvents !== 'none';
      });
    }).length;
    const bar = getComputedStyle(document.querySelector('.topbar')!, '::before');
    const barBottom = document.querySelector('.topbar')!.getBoundingClientRect().bottom + 18;
    return {
      covered,
      // the top bar's dark ground (which ends in a gradient) must not be drawn across the sentence
      barGroundOverSentence: bar.display !== 'none' && bar.content !== 'none' && barBottom > line.getBoundingClientRect().top,
      styles: [...new Set(words.map((w) => `${getComputedStyle(w).color} ${getComputedStyle(w).opacity} ${getComputedStyle(w).filter}`))],
    };
  });
  expect(seen.covered).toBe(0);
  expect(seen.barGroundOverSentence).toBe(false);
  expect(seen.styles).toEqual(['rgb(237, 230, 214) 1 none']);
  await ctx.close();
});

test('owner review: on a phone the top bar stays on one line, above the headline, inside the window', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  const page = await ctx.newPage();
  await page.goto('/' + enc('The admiral drank coffee and tea with sugar on a sofa'));
  await page.waitForSelector('body[data-phase="migrate"]', { timeout: 20_000 });
  const seen = await page.evaluate(() => {
    const parts = [document.querySelector('.topbar .mark')!, ...document.querySelectorAll('.topbar__nav > *')].map((e) => e.getBoundingClientRect());
    return {
      tallest: Math.max(...parts.map((r) => r.height)),
      lowest: Math.max(...parts.map((r) => r.bottom)),
      right: Math.max(...parts.map((r) => r.right)),
      overlap: parts.some((a, i) => parts.some((b, j) => j > i && a.right > b.left && b.right > a.left)),
      headlineTop: document.getElementById('sentence-line')!.getBoundingClientRect().top,
    };
  });
  expect(seen.tallest).toBeLessThan(40); // one line each (two lines were 39 px of text in a 51 px box)
  expect(seen.lowest).toBeLessThanOrEqual(seen.headlineTop);
  expect(seen.right).toBeLessThanOrEqual(375);
  expect(seen.overlap).toBe(false);
  await ctx.close();
});
