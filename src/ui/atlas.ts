import type { ResolvedWord, Token } from '../data/types';
import { familyColor, familyLabel, originStats, textInk, wordFamily, wordInks } from './families';
import { countLabel, depthStats, entryStats } from './entry';
import { tokenSpace } from '../data/tokenize';

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

export interface AtlasHandlers {
  onWord(i: number): void;
  onSave(): void;
  onCopy(): void;
  onShare(): void;
  onAgain(): void;
  onReplay(): void;
  /** a word in the sentence is hovered or focused (-1: none): highlight its path */
  onHover?(i: number): void;
  /** the small marker after a word with several meanings was tapped: show meaning `sense` of token `token` */
  onAltSense?(token: number, sense: number): void;
}

/** Milestone 1: the meaning the marker switches to: the next one in the list, round to the first again. */
export function nextSense(current: number, count: number): number {
  return count > 0 ? (current + 1) % count : 0;
}

/**
 * Milestone 1: the marker after a word that has other meanings (light: brightness / not heavy / to set alight).
 * One tap shows the next meaning and the globe redraws its origin; the word itself still opens the card, where
 * all the meanings are listed.
 */
export function altMarker(w: ResolvedWord): string {
  if (!w.senses || w.senses.length < 2 || w.part) return '';
  const cur = w.sense ?? 0;
  const next = nextSense(cur, w.senses.length);
  const label = `${w.token.text} here means “${w.senses[cur].label}” (meaning ${cur + 1} of ${w.senses.length}). Switch to “${w.senses[next].label}”`;
  return `<button type="button" class="alt" data-alt="${w.index}" data-next="${next}" aria-label="${esc(label)}" title="Other meaning: ${esc(w.senses[next].label)}"><i aria-hidden="true"></i></button>`;
}

/**
 * Review B7: a wrapping row of items (the statistics, the legend) never leaves one item alone on its last line:
 * the box is narrowed step by step until the last line holds two or more, unless that would add a line.
 */
export function balanceRows(el: HTMLElement): void {
  el.style.maxWidth = '';
  el.classList.remove('is-wrapl');
  const items = [...el.children].filter((c) => (c as HTMLElement).offsetParent !== null && !c.classList.contains('st__dot')) as HTMLElement[];
  if (items.length < 3) return;
  const rows = () => {
    const tops: number[] = [];
    for (const it of items) { const t = it.getBoundingClientRect().top; if (!tops.some((x) => Math.abs(x - t) < 4)) tops.push(t); }
    const last = Math.max(...tops);
    return { n: tops.length, last: items.filter((it) => Math.abs(it.getBoundingClientRect().top - last) < 4).length };
  };
  const r0 = rows();
  if (r0.n < 2 || r0.last >= 2) return;
  const n0 = r0.n;
  // narrow the box step by step until the last line holds two or more, without adding a line
  const narrow = (): boolean => {
    el.style.maxWidth = '';
    if (rows().last >= 2 || rows().n < n0) return true;
    let w = el.getBoundingClientRect().width;
    for (let k = 0; k < 40 && w > 120; k++) {
      w -= 12;
      el.style.maxWidth = `${w}px`;
      const r = rows();
      if (r.n > n0) break;
      if (r.last >= 2) return true;
    }
    el.style.maxWidth = '';
    return false;
  };
  if (narrow()) return;
  // (Phase 3 build 3: when a long label, "PAMA-NYUNGAN (ABORIGINAL AUSTRALIAN)", leaves no way to balance the
  // rows, it may wrap onto two lines, and the rows are balanced again: 3 + 1 becomes 2 + 2 or one row)
  el.classList.add('is-wrapl');
  if (!narrow()) el.classList.remove('is-wrapl');
}

/** The end state: the sentence tinted by origin, stats, legend, and actions. */
export class AtlasUI {
  private root = document.getElementById('atlas')!;
  private sentence = document.getElementById('atlas-sentence')!;
  private stats = document.getElementById('atlas-stats')!;
  private legend = document.getElementById('atlas-legend')!;
  private entry = document.getElementById('atlas-entry')!;
  private buttons: HTMLButtonElement[] = [];

  constructor(h: AtlasHandlers) {
    this.sentence.addEventListener('click', (e) => {
      const alt = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-alt]');
      if (alt) { h.onAltSense?.(Number(alt.dataset.alt), Number(alt.dataset.next)); return; }
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-w]');
      if (b) h.onWord(Number(b.dataset.w));
    });
    // hovering or focusing a word lights up its path and dims the rest (review round 4)
    const hover = (e: Event) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-w]');
      h.onHover?.(b ? Number(b.dataset.w) : -1);
    };
    this.sentence.addEventListener('pointerover', hover);
    this.sentence.addEventListener('pointerleave', () => h.onHover?.(-1));
    this.sentence.addEventListener('focusin', hover);
    this.sentence.addEventListener('focusout', (e) => {
      if (!this.sentence.contains(e.relatedTarget as Node | null)) h.onHover?.(-1);
    });
    document.getElementById('save-btn')!.addEventListener('click', () => h.onSave());
    document.getElementById('copy-btn')!.addEventListener('click', () => h.onCopy());
    const share = document.getElementById('share-btn') as HTMLButtonElement;
    share.hidden = typeof navigator.share !== 'function';
    share.addEventListener('click', () => h.onShare());
    document.getElementById('again-btn')!.addEventListener('click', () => h.onAgain());
    document.getElementById('replay-btn')!.addEventListener('click', () => h.onReplay());
  }

  show(words: ResolvedWord[], tokens: Token[]): void {
    // a compound's parts share a token: the token stands for its first part (Phase 3 item 7)
    const byToken = new Map<number, number>();
    words.forEach((w, i) => { if (!byToken.has(w.index)) byToken.set(w.index, i); });
    const inks = wordInks(words);
    let html = '';
    tokens.forEach((t, ti) => {
      const sp = esc(tokenSpace(t, ti));
      const wi = byToken.get(ti);
      if (wi === undefined) {
        // (a piece of several words, the untraced tail of a long sentence, must still wrap)
        html += /\s/.test(t.text) ? `${sp}${esc(t.pre)}<span class="is-plain">${esc(t.text)}</span>${esc(t.post)}` : `${sp}<span class="nw">${esc(t.pre)}<span class="is-plain">${esc(t.text)}</span>${esc(t.post)}</span>`;
        return;
      }
      const w = words[wi];
      const missing = w.status === 'missing';
      const fam = wordFamily(w);
      const cls = [w.isFunction ? 'is-function' : '', w.status !== 'ok' ? 'is-unknown' : '', missing ? 'is-missing' : ''].filter(Boolean).join(' ');
      const what = missing ? 'not in our data' : familyLabel(fam);
      // (Phase 3 build 3: a word and its punctuation never part at a line end, "bungalow," never ", curry")
      html += `${sp}<span class="nw">${esc(t.pre)}<button type="button" data-w="${wi}" class="${cls}"${missing ? '' : ` style="color:${textInk(inks[wi])}"`} aria-pressed="false" aria-label="${esc(t.text)}: ${esc(what)} — show its journey">${esc(t.text)}</button>${altMarker(w)}${esc(t.post)}</span>`;
    });
    this.sentence.innerHTML = html;
    this.buttons = [...this.sentence.querySelectorAll<HTMLButtonElement>('button[data-w]')];

    // every family in the legend is in the stats and the shares add up to 100 (largest remainder)
    const { stats, notInData } = originStats(words);
    // a designed block on wide screens (one figure per family), a single line on phones
    const parts = stats.map((s) => `<span class="st"><b style="color:${textInk(familyColor(s.family))}">${s.pct}%</b> <span class="st__l">${esc(s.label)}</span></span>`);
    if (notInData) parts.push(`<span class="st atlas__missing"><b>${notInData}</b> <span class="st__l">${notInData === 1 ? 'word' : 'words'} not in our data</span></span>`);
    // (review B7/B12: "N via X" never breaks inside, and the "·" ends a line, never starts one: it is glued
    // to the item before it with a no-break space)
    this.stats.innerHTML = parts.join('<span class="st__dot" aria-hidden="true"> · </span>');

    // second line: how the words came into English, and for native words how far back they go
    const rows = entryStats(words);
    const dot = '<span aria-hidden="true"> ·</span> ';
    const item = (n: number, text: string) => `<span class="nw"><b>${countLabel(n)}</b> ${esc(text)}</span>`;
    let entry = rows.map((r) => item(r.n, r.text)).join(dot);
    const depth = depthStats(words);
    const lead = stats.length > 0 && stats[0].pct >= 80;
    if (lead && depth.length) entry += ` <span class="atlas__depth">${depth.map((d, k) => item(d.n, `${k ? 'to' : 'traced back to'} ${d.langName}`)).join(dot)}</span>`;
    this.entry.innerHTML = entry;
    this.entry.hidden = !rows.length;
    // one family dominates: the family line says little, so the entry line leads
    this.root.classList.toggle('is-one-family', lead);

    this.legend.innerHTML =
      stats.map((s) => `<li style="color:${familyColor(s.family)}"><i></i><span style="color:var(--bone-2)">${esc(s.label)}</span></li>`).join('') +
      // every line style About describes, in About's words (Phase 3 visual item 7)
      '<li class="is-key"><i></i>inherited</li><li class="is-key is-dashed"><i></i>borrowed</li>' +
      '<li class="is-key is-faint"><i></i>uncertain ? or modelled on</li><li class="is-key is-dotted"><i></i>ultimately</li>';
    this.root.hidden = false;
    this.setSelected(-1);
    this.balance();
  }

  /** Review B7: no statistic or legend item alone on its line (the rows are re-balanced on resize too). */
  balance(): void {
    for (const el of [this.stats, this.legend]) balanceRows(el);
  }

  hide(): void {
    this.root.hidden = true;
  }

  setSelected(i: number): void {
    this.sentence.classList.toggle('has-focus', i >= 0);
    for (const b of this.buttons) b.setAttribute('aria-pressed', String(Number(b.dataset.w) === i));
  }

  focusWord(i: number): void {
    this.buttons.find((b) => Number(b.dataset.w) === i)?.focus();
  }

  /** Back on the meaning marker of a token after its meaning was switched (keyboard users keep their place). */
  focusAlt(token: number): boolean {
    const b = this.sentence.querySelector<HTMLButtonElement>(`button[data-alt="${token}"]`);
    b?.focus({ preventScroll: true });
    return !!b;
  }

  /** Move focus to the result as a whole (its heading), not to the first word: no focus ring appears
   *  on a word nobody chose, but keyboard and screen-reader users land on the result. */
  focusResult(): void {
    this.root.focus({ preventScroll: true });
  }
}
