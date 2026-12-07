import type { Hop, ResolvedWord } from '../data/types';
import { hopFormHtml } from './forms';
import { familyColor, originLabel, textInk, wordFamily } from './families';

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

export function wiktionaryUrl(word: string): string {
  return `https://en.wiktionary.org/wiki/${encodeURIComponent(word.replace(/ /g, '_'))}#English`;
}

function hopItems(hops: Hop[], today: string): string {
  return hops
    .map((h, i) => {
      if (i === 0) {
        return `<li><span class="form">${esc(today)}</span><span class="meta">Modern English <span class="yr">today</span></span></li>`;
      }
      const rel = h.rel === 'root' ? 'formed from' : h.rel === 'bor' ? 'borrowed' : h.rel === 'cal' ? 'modelled on' : 'inherited';
      const recon = h.recon ? '<span class="rel">reconstructed</span>' : '';
      const unsure = h.uncertain ? '<span class="rel rel--unsure">uncertain ?</span>' : '';
      const ult = h.ultimately ? '<span class="rel rel--unsure">ultimately</span>' : '';
      const gloss = h.gloss ? `<span class="gloss">“${esc(h.gloss)}”</span>` : '';
      // Phase 3 item 6: a second source named beside this step ("and Old French part")
      const also = h.also ? `<span class="also">${esc(h.also)}</span>` : '';
      const lang = h.rel === 'root' ? 'English word' : esc(h.langName);
      return `<li class="is-${h.rel}${h.uncertain || h.rel === 'cal' ? ' is-unsure' : ''}${h.ultimately ? ' is-ult' : ''}"><span class="form">${hopFormHtml(h)}</span>${gloss}<span class="meta">${lang} <span class="yr">${esc(h.date)}</span><span class="rel">${rel}</span>${ult}${recon}${unsure}</span>${also}</li>`;
    })
    .join('');
}

/** Card with one word's full chain, opened by clicking a word in the atlas. */
export class WordCard {
  private root = document.getElementById('wordcard')!;
  private fam = document.getElementById('wc-family')!;
  private word = document.getElementById('wc-word')!;
  private chain = document.getElementById('wc-chain')!;
  private note = document.getElementById('wc-note')!;
  private link = document.getElementById('wc-link') as HTMLAnchorElement;
  private senses: HTMLElement;
  current = -1;

  /** onSense(token index, sense index): the visitor chose another meaning of the word (Phase 3 item 4) */
  constructor(
    private onClose: () => void,
    private onSense?: (token: number, sense: number) => void,
  ) {
    document.getElementById('wc-close')!.addEventListener('click', () => this.close());
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.close();
    });
    this.senses = document.createElement('div');
    this.senses.className = 'wordcard__senses';
    this.senses.hidden = true;
    this.chain.before(this.senses);
    this.senses.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-sense]');
      if (!b || b.getAttribute('aria-pressed') === 'true') return;
      this.onSense?.(Number(b.dataset.token), Number(b.dataset.sense));
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** `all`: every word of the sentence (a compound's other parts are shown with it) */
  open(w: ResolvedWord, all: ResolvedWord[] = [w]): void {
    this.current = all.indexOf(w) >= 0 ? all.indexOf(w) : w.index;
    const parts = w.part ? all.filter((x) => x.index === w.index && x.part) : [w];
    this.fam.textContent = w.part ? `A compound: ${parts.map((p) => p.part!.of).join(' + ')}` : originLabel(w);
    this.fam.style.color = w.part ? 'var(--bone-2)' : textInk(familyColor(wordFamily(w)));
    this.word.textContent = w.token.text;
    const lower = w.token.text.toLowerCase();

    // the meanings this spelling has: the one shown is pressed; another one re-draws the map
    if (w.senses && w.senses.length > 1 && !w.part) {
      const cur = w.sense ?? 0;
      this.senses.innerHTML =
        `<span class="wordcard__senses-h">Meaning</span>` +
        w.senses
          .map((s, k) => `<button type="button" data-token="${w.index}" data-sense="${k}" aria-pressed="${k === cur}">${esc(s.label)}</button>`)
          .join('');
      this.senses.hidden = false;
    } else {
      this.senses.innerHTML = '';
      this.senses.hidden = true;
    }

    if (w.part) {
      // Phase 3 item 7: each part with its own journey
      this.chain.innerHTML = parts
        .map((p) => `<li class="wordcard__part"><span class="wordcard__part-h" style="color:${textInk(familyColor(wordFamily(p)))}">${esc(p.part!.of)} · ${esc(originLabel(p))}</span><ol class="wordcard__chain wordcard__chain--part">${p.hops.length > 1 ? hopItems(p.hops, p.part!.of) : `<li><span class="form">${esc(p.part!.of)}</span><span class="meta">${esc(p.note ?? 'no journey recorded')}</span></li>`}</ol></li>`)
        .join('');
      this.chain.classList.add('has-parts');
    } else {
      this.chain.innerHTML = hopItems(w.hops, lower);
      this.chain.classList.remove('has-parts');
    }

    const hops = parts.flatMap((p) => p.hops);
    const notes: string[] = [];
    if (w.part) {
      notes.push(`Formed in English from ${parts.map((p) => `“${esc(p.part!.of)}”`).join(' and ')}: each part is drawn on the map, and the word counts in equal shares toward each part’s family.`);
      if (w.compoundNote) notes.push(`Wiktionary: “${esc(w.compoundNote)}”`);
    } else {
      if (w.base && w.base !== (w.token.norm ?? lower)) notes.push(`Traced through its base form “${esc(w.base)}”.`);
      if (w.note) notes.push(`Wiktionary: “${esc(w.note)}”`);
    }
    if (w.nameLike) notes.push(w.nameLike === 'name' ? 'A name, not counted in the shares.' : 'An abbreviation, not counted in the shares.');
    else if (w.status === 'note') notes.push('No journey is drawn: the entry gives no older forms to follow.');
    if (w.status === 'unknown') notes.push('Origin unknown — Wiktionary’s editors record no settled etymology.');
    if (w.status === 'missing') notes.push('This word’s origin is not in our data, so it stays in England.');
    if (w.status === 'imitative') notes.push('Imitative: the word was made to copy a sound.');
    if (hops.some((h) => h.recon)) notes.push('* marks a reconstructed form: never written down, rebuilt by linguists.');
    if (hops.some((h) => h.rel === 'cal')) notes.push('“Modelled on” marks a calque: the word copies the pattern of a foreign one, which is not its ancestor; drawn faint, and not used for the colour.');
    if (hops.some((h) => h.ultimately)) notes.push('“Ultimately” marks a jump where the entry skips the steps in between; it is drawn as a dotted line.');
    if (hops.some((h) => h.uncertain)) notes.push('“Uncertain ?” marks a step the sources give only as possible; it is drawn fainter, with a question mark, on the map.');
    if (hops.some((h) => h.also)) notes.push('Where the entry names two sources for one step, the journey follows the first and the second is named under it.');
    if (hops.length > 1) notes.push('Places are approximate; a date range is the period of that language, not of this word.');
    this.note.innerHTML = notes.join(' ');
    const target = w.base ?? w.token.norm ?? lower;
    this.link.href = wiktionaryUrl(target);
    this.root.hidden = false;
  }

  close(): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    this.current = -1;
    this.onClose();
  }
}
