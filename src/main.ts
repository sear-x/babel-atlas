import './styles/fonts.css'; // Latin subsets of the fonts actually used (review round 3)
import './styles/main.css';
import type { Phase } from './scene/choreography';
import type { Stage, StageHooks } from './scene/stage';
import { createGlobeStage } from './scene/globe-stage';
import { createTextStage } from './scene/text-stage';
import { DataLoader } from './data/loader';
import { resolveSentence } from './data/resolve';
import { decodeMeanings, decodeSentence, encodeSentence, PUBLIC_URL, shareUrl } from './share/link';
import type { ResolvedWord, Token } from './data/types';
import { InputUI } from './ui/input';
import { AtlasUI } from './ui/atlas';
import { WordCard } from './ui/wordcard';
import { Credits } from './ui/credits';
import { EXAMPLES, nextExample, revealIntro } from './ui/intro';
import { joinTokens } from './data/tokenize';
import { setSentenceFamilies } from './ui/families';
import { canvasToBlob, downloadBlob, ensureFonts, posterFileName, renderPoster } from './share/poster';

// an unsupported browser (see the check in index.html) keeps its plain message; nothing below runs there
if ((window as unknown as { __babelOk?: boolean }).__babelOk === false) throw new Error('[babel-atlas] browser not supported');
const params = new URLSearchParams(location.search);
const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion = () => reducedMQ.matches || params.has('reduced');
const loader = new DataLoader();

function setState(phase: Phase) {
  document.body.dataset.state = phase === 'idle' ? 'intro' : phase === 'atlas' ? 'atlas' : 'playing';
  document.body.dataset.phase = phase;
}

let shown: { words: ResolvedWord[]; tokens: Token[] } = { words: [], tokens: [] };
let current = '';

const hooks: StageHooks = {
  onAtlas: (words, tokens) => atlasReady(words, tokens),
  onPhase: setState,
  reducedMotion,
  onHidden: (hidden) => void (dragHint.hidden = !hidden),
};

// "Drag to turn the globe": shown on the results while a word's far end is on the other side (Milestone 1)
const dragHint = document.getElementById('drag-hint')!;

function webglAvailable(): boolean {
  if (params.has('nogl')) return false;
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

let stage: Stage;
let debug: Record<string, unknown> = {};
const canvas = document.getElementById('gl') as HTMLCanvasElement;
// the globe reports through these; once it is retired (graphics lost, below) its late calls are ignored
let glRetired = false;
const glHooks: StageHooks = {
  onAtlas: (w, t) => void (glRetired || hooks.onAtlas(w, t)),
  onPhase: (p) => void (glRetired || hooks.onPhase(p)),
  reducedMotion,
  onHidden: (h) => void (glRetired || hooks.onHidden?.(h)),
};
let lastPlayed: { words: ResolvedWord[]; tokens: Token[] } | null = null;

/**
 * Milestone 1: if the browser takes the graphics away (a phone switching apps, a GPU reset, too many tabs),
 * never leave a black globe. Say so and wait: when the browser gives the graphics back the page reloads (the
 * address already carries the sentence and the chosen meanings, so the same result returns). If they are not
 * back within 4 seconds, the visit goes on with the text results and no globe.
 */
const RESTORE_WAIT_MS = 4000;
let restoreTimer = 0;
function fallBackToText() {
  if (stage.kind === 'text') return;
  console.warn('[babel-atlas] no 3D graphics; showing the results without the globe');
  const was = stage.phase;
  glRetired = true;
  try {
    stage.reset();
  } catch {
    /* the globe is gone; nothing to tidy */
  }
  document.getElementById('labels')!.replaceChildren();
  document.getElementById('timeline')!.hidden = true;
  dragHint.hidden = true;
  for (const c of [...document.body.classList]) if (c.startsWith('tier-')) document.body.classList.remove(c);
  stage = createTextStage(hooks);
  debug = {};
  if (was !== 'idle' && lastPlayed) stage.play(lastPlayed.words, lastPlayed.tokens);
  else hooks.onPhase('idle');
}
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); // lets the browser restore the context
  if (stage.kind === 'text') return;
  toast('The 3D graphics stopped. Trying to bring the globe back…');
  clearTimeout(restoreTimer);
  restoreTimer = window.setTimeout(fallBackToText, RESTORE_WAIT_MS);
});
canvas.addEventListener('webglcontextrestored', () => {
  if (stage.kind === 'text') return;
  clearTimeout(restoreTimer);
  location.reload();
});

if (webglAvailable()) {
  try {
    const s = createGlobeStage(canvas, glHooks, params.has('fps'));
    stage = s;
    debug = s.debug;
  } catch (err) {
    console.warn('[babel-atlas] WebGL failed to start; showing the results without the globe', err);
    stage = createTextStage(hooks);
  }
} else {
  stage = createTextStage(hooks);
}

// ---------- toast ----------
const toastEl = document.getElementById('toast')!;
let toastTimer = 0;
function toast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('is-on'), 2600);
}

// ---------- atlas panel and word card ----------
let selectedWord = -1;
// Phase 3 item 4: meanings the visitor chose in the word card (token index -> sense), for this sentence
let senseChoice = new Map<number, number>();
let reopenToken = -1;
// the token whose meaning marker was tapped: after the redraw the focus returns to it, no card opens
let refocusAlt = -1;
const wordcard = new WordCard(
  () => {
    const was = selectedWord;
    selectedWord = -1;
    stage.select(-1);
    atlas.setSelected(-1);
    if (was >= 0) atlas.focusWord(was);
  },
  (token, sense) => void switchSense(token, sense),
);

/** The visitor picked another meaning of a word: resolve again, redraw the globe and the statistics at once
 *  (no flight). From the word card the card reopens on that word; from the marker in the sentence no card
 *  opens, and a short message names the meaning now shown. The poster follows, as it draws what is shown. */
async function switchSense(token: number, sense: number, fromCard = true) {
  if (!current) return;
  senseChoice.set(token, sense);
  const { tokens, words } = await resolveSentence(current, loader, { senses: senseChoice });
  // the link carries the picked meanings (Phase 3 review): Copy link and a reload show the same atlas
  history.replaceState(null, '', encodeSentence(current, senseChoice));
  setSentenceFamilies(words);
  reopenToken = fromCard ? token : -1;
  refocusAlt = fromCard ? -1 : token;
  if (!fromCard) {
    const w = words.find((x) => x.index === token);
    if (w?.senses) toast(`${w.token.text}: ${w.senses[w.sense ?? 0].label} (${(w.sense ?? 0) + 1} of ${w.senses.length})`);
  }
  wordcard.close();
  atlas.hide();
  lastPlayed = { words, tokens };
  stage.play(words, tokens);
  stage.skip();
}

const atlas = new AtlasUI({
  onWord(i) {
    if (wordcard.current === i) {
      wordcard.close();
      return;
    }
    selectedWord = i;
    wordcard.open(shown.words[i], shown.words); // open first: the globe moves into the space the card leaves
    stage.select(i);
    atlas.setSelected(i);
  },
  onSave: () => savePoster(),
  onCopy: () => copyLink(),
  onShare: () => shareLink(),
  onAgain() {
    backToLanding(nextExample());
    inputUI.input.focus();
    inputUI.showStart();
  },
  onReplay() {
    wordcard.close();
    atlas.hide();
    stage.play(shown.words, shown.tokens);
  },
  // hovering or focusing a word lights up its path; letting go returns to the open card's word (if any)
  onHover: (i) => stage.highlight?.(i >= 0 ? i : selectedWord),
  onAltSense: (token, sense) => void switchSense(token, sense, false),
});

new Credits();

function atlasReady(words: ResolvedWord[], tokens: Token[]) {
  shown = { words, tokens };
  atlas.show(words, tokens);
  if (reopenToken >= 0) {
    const i = words.findIndex((w) => w.index === reopenToken);
    reopenToken = -1;
    if (i >= 0) {
      selectedWord = i;
      wordcard.open(words[i], words);
      stage.select(i);
      atlas.setSelected(i);
      return;
    }
  }
  if (refocusAlt >= 0) {
    const token = refocusAlt;
    refocusAlt = -1;
    if (atlas.focusAlt(token)) return;
  }
  // move focus to the result (its container, not the first word, so no stray focus ring)
  requestAnimationFrame(() => atlas.focusResult());
}

/** Back to the landing screen, with `text` in the sentence box. */
function backToLanding(text: string) {
  wordcard.close();
  atlas.hide();
  if (stage.phase !== 'idle') stage.reset();
  current = '';
  history.replaceState(null, '', location.pathname + location.search);
  inputUI.prefill(text, 0);
}

// ---------- "New sentence" (top bar, during the flight and on the results) ----------
// Owner review: it used to open a second sentence box on top of the headline, which read as a fault. It now
// does one plain thing: back to the start screen with the sentence in the box, selected, ready to be typed over.
// ("Try another" on the results does the same with the next example sentence.)
document.getElementById('new-btn')!.addEventListener('click', () => {
  backToLanding(sentenceText() || nextExample());
  inputUI.input.focus();
  inputUI.input.select();
});

function sentenceText(): string {
  return joinTokens(shown.tokens) || current;
}

/** the meanings picked in the word card, for the sentence on screen */
const pickedMeanings = () => (current ? senseChoice : undefined);

async function copyLink() {
  const url = shareUrl(sentenceText(), PUBLIC_URL, pickedMeanings());
  if (!url) return;
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    window.prompt('Copy this link:', url);
  }
}

async function shareLink() {
  const url = shareUrl(sentenceText(), PUBLIC_URL, pickedMeanings());
  try {
    // with a public address: the link; without one: the picture itself (Phase 2 item 14)
    if (url) await navigator.share({ title: 'Babel Atlas', text: sentenceText(), url });
    else {
      const file = await posterFile();
      if (file) await navigator.share({ title: 'Babel Atlas', text: sentenceText(), files: [file] });
    }
  } catch {
    /* cancelled */
  }
}

/** The poster as a PNG file, in the shape chosen beside Save image. */
let posterShape: 'tall' | 'wide' = 'tall';
async function posterFile(): Promise<File | null> {
  if (!shown.words.length) return null;
  const fontsOk = await ensureFonts();
  document.body.dataset.posterFonts = String(fontsOk);
  const c = await renderPoster(shown, posterShape);
  return new File([await canvasToBlob(c)], posterFileName(sentenceText(), posterShape), { type: 'image/png' });
}
document.getElementById('save-shape')?.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-shape]');
  if (!b) return;
  posterShape = b.dataset.shape === 'wide' ? 'wide' : 'tall';
  document.querySelectorAll<HTMLButtonElement>('#save-shape button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
});
// no public address: nothing to copy (Share still sends the image where the browser can)
(document.getElementById('copy-btn') as HTMLButtonElement).hidden = !PUBLIC_URL;

let saving = false;
async function savePoster() {
  if (saving || !shown.words.length) return;
  saving = true;
  const btn = document.getElementById('save-btn') as HTMLButtonElement;
  btn.disabled = true;
  toast('Drawing your image…');
  try {
    // Phase 2 item 15: one PNG, portrait unless the visitor picked landscape; on a phone the share
    // sheet (save to photos, send) when the browser can share files, else a download
    const file = await posterFile();
    if (!file) return;
    const phone = window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 900;
    if (phone && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'Babel Atlas' });
      } catch {
        /* cancelled */
      }
    } else {
      downloadBlob(file, file.name);
      toast(posterShape === 'tall' ? 'Saved the poster (1200×1500)' : 'Saved the wide image (1200×630)');
    }
  } catch (err) {
    console.warn(err);
    toast('Sorry — the image could not be made in this browser');
  } finally {
    saving = false;
    btn.disabled = false;
  }
}

// ---------- layout ----------
// (review B7: the results' rows are re-balanced first, as the globe is placed in the space they leave)
window.addEventListener('resize', () => { atlas.balance(); stage.resize(); });
void document.fonts?.ready.then(() => atlas.balance());
stage.resize();
setState('idle');
revealIntro();

// ---------- playing a sentence ----------
let slowTimer = 0;
async function play(text: string, meanings?: Map<number, number>) {
  const s = text.trim();
  if (!s) return;
  if (meanings) senseChoice = meanings;
  else if (s !== current) senseChoice = new Map();
  current = s;
  inputUI.setBusy(true);
  document.body.classList.add('is-loading');
  clearTimeout(slowTimer);
  slowTimer = window.setTimeout(() => inputUI.setHint('Looking up your words…'), 400);
  try {
    const { tokens, words } = await resolveSentence(s, loader, { senses: senseChoice });
    if (current !== s) return;
    if (!words.length) {
      inputUI.setHint('Nothing to trace there — try some words.');
      return;
    }
    // no word has a journey (all unknown, or not in the data): no flight, a short friendly note instead
    if (!words.some((w) => w.hops.length > 1)) {
      const notIn = words.every((w) => w.status === 'missing');
      backToLanding(s);
      const quoted = words.slice(0, 3).map((w) => `“${w.token.text}”`).join(', ') + (words.length > 3 ? '…' : '');
      inputUI.offerExamples(
        notIn
          ? `None of these words are in our data (${quoted}), so there is no journey to show. Try one of these:`
          : `We don't know where these words come from (${quoted}): their origin is unknown or not in our data. Try one of these:`,
        [EXAMPLES[0], EXAMPLES[1]],
        (ex) => play(ex),
      );
      return;
    }
    inputUI.setHint('');
    setSentenceFamilies(words); // this sentence's family colours, kept clearly apart (review round 4)
    history.replaceState(null, '', encodeSentence(s, senseChoice));
    wordcard.close();
    atlas.hide();
    lastPlayed = { words, tokens };
    stage.play(words, tokens);
  } catch (err) {
    console.warn(err);
    inputUI.setHint('The word data could not be loaded. Check your connection and try again.');
  } finally {
    clearTimeout(slowTimer);
    inputUI.setBusy(false);
    document.body.classList.remove('is-loading');
  }
}

const inputUI = new InputUI({ onSubmit: (t) => play(t) });

function fromHash(): boolean {
  const s = decodeSentence(location.hash);
  if (!s) return false;
  inputUI.prefill(s, 0);
  play(s, decodeMeanings(location.hash));
  return true;
}
window.addEventListener('hashchange', () => {
  const s = decodeSentence(location.hash);
  if (s === current) return;
  // the link no longer names a sentence (browser Back, or #s=… removed by hand): back to the landing
  if (!s) {
    if (stage.phase !== 'idle' || current) backToLanding(sentenceText() || nextExample());
    return;
  }
  fromHash();
});
// No auto-play: the landing screen stays until the visitor presses Trace or Enter. A share link
// (#s=…) is the exception — following one is asking to see that sentence, so it plays.
if (!fromHash()) inputUI.prefill(nextExample(), 0);

// ---------- keyboard ----------
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  const playing = stage.phase === 'lift' || stage.phase === 'migrate';
  if (e.key === ' ' && playing && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault();
    stage.togglePause();
  } else if (e.key === 'Escape' && playing) {
    stage.skip();
  } else if (e.key === 'Escape' && wordcard.isOpen) {
    wordcard.close();
  }
});

// ---------- render loop ----------
// The flight runs on wall-clock time: each frame advances by the real time since the last one, so a
// slow or throttled browser shows fewer frames but the same pace (it used to cap each step at 0.05 s,
// which made the flight crawl below 20 fps). Steps are capped at 1 s, and the time a hidden tab spends
// in the background is skipped rather than jumped over.
let last = performance.now();
document.addEventListener('visibilitychange', () => {
  last = performance.now();
});
function frame(now: number) {
  const dt = Math.max(0, Math.min(1, (now - last) / 1000));
  last = now;
  stage.frame(dt, now / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

if (import.meta.env.DEV) {
  (window as unknown as { __app: unknown }).__app = {
    ...debug,
    stage,
    /** dev-only: draws public/og.png from the sentence on screen (used by scripts/make-og.mjs) */
    makeOg: async () => (await import('./share/poster')).renderOgImage(shown).then((c) => c.toDataURL('image/png')),
  };
}
