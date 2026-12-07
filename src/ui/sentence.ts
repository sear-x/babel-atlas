import type { HeadState } from '../gl/trails';
import type { ResolvedWord, Token } from '../data/types';

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** The sentence across the top while it plays; the words in flight light up. (The forms they reach
 *  are shown by the labels on the globe; a tiny second row here was illegible and was removed.) */
export class SentenceLine {
  private root = document.getElementById('sentence-line')!;
  private spans: (HTMLElement | null)[] = [];

  render(tokens: Token[], words: ResolvedWord[]): void {
    // a compound's parts share a token: the token stands for its first part (Phase 3 item 7)
    const byToken = new Map<number, number>();
    words.forEach((w, i) => { if (!byToken.has(w.index)) byToken.set(w.index, i); });
    let html = '';
    tokens.forEach((t, ti) => {
      const wi = byToken.get(ti);
      const pre = esc(t.pre);
      const post = esc(t.post);
      const joined = t.join ? ' is-joined' : '';
      if (wi === undefined) {
        html += `<span class="w is-plain${joined}">${pre}${esc(t.text)}${post}</span>`;
        return;
      }
      const w = words[wi];
      html += `<span class="w${w.isFunction ? ' is-quiet' : ''}${joined}" data-w="${wi}">${pre}${esc(t.text)}${post}</span>`;
    });
    this.root.innerHTML = html;
    this.spans = words.map((w) => this.root.querySelector<HTMLElement>(`[data-w="${byToken.get(w.index)}"]`));

  }

  wordEls(): (HTMLElement | null)[] {
    return this.spans;
  }

  clear(): void {
    this.root.innerHTML = '';
    this.spans = [];
  }

  /** Light up the words whose stream is in flight. */
  update(states: HeadState[]): void {
    this.spans.forEach((el) => el?.classList.remove('is-active'));
    states.forEach((s, i) => { if (s.phase === 'moving') this.spans[i]?.classList.add('is-active'); });
  }
}
