import { MAX_CHARS, MAX_WORDS, countWords } from '../data/tokenize';

export interface InputHandlers {
  onSubmit(text: string): void;
}

/**
 * The sentence box. Pre-filled with an example; nothing plays until the visitor presses Trace or
 * Enter. (The countdown code below is kept for prefill(text, ms > 0) but the app no longer uses it.)
 */
export class InputUI {
  readonly input = document.getElementById('sentence') as HTMLInputElement;
  private form = document.getElementById('composer') as HTMLFormElement;
  private count = document.getElementById('count')!;
  private hint = document.getElementById('hint')!;
  private btn = document.getElementById('trace-btn') as HTMLButtonElement;
  private timer = 0;
  private autoplayAt = 0;
  private raf = 0;

  constructor(private h: InputHandlers) {
    this.input.maxLength = MAX_CHARS;
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submit();
    });
    const cancel = () => this.cancelAutoplay('Edit the sentence, or press Trace.');
    this.input.addEventListener('pointerdown', cancel);
    this.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') cancel();
    });
    this.input.addEventListener('input', () => {
      this.cancelAutoplay();
      this.updateCount();
    });
    this.input.addEventListener('paste', cancel);
  }

  private submit() {
    const text = this.input.value.replace(/\s+/g, ' ').trim();
    if (!text) {
      this.setHint('Type a sentence first — any English will do.');
      this.input.focus();
      return;
    }
    if (countWords(text) === 0) {
      this.setHint('Try some words — numbers and punctuation have no journey to show.');
      return;
    }
    this.cancelAutoplay();
    this.h.onSubmit(text);
  }

  setHint(text: string): void {
    this.hint.textContent = text;
  }

  setBusy(busy: boolean): void {
    this.btn.disabled = busy;
    this.btn.setAttribute('aria-busy', String(busy));
  }

  updateCount(): void {
    const n = countWords(this.input.value);
    this.count.textContent = `${Math.min(n, 99)}/${MAX_WORDS}`;
    this.count.style.color = n > MAX_WORDS ? 'var(--deep)' : '';
    if (n > MAX_WORDS) this.setHint(`Only the first ${MAX_WORDS} words will travel.`);
    else if (this.input.value.length >= MAX_CHARS) this.setHint(`That's the ${MAX_CHARS}-character limit.`);
    else if (!this.autoplayAt) this.setHint('');
  }

  /** Fill in an example; if autoplayMs > 0, trace it after that long unless the visitor acts first. */
  prefill(text: string, autoplayMs: number): void {
    this.input.value = text;
    this.showStart();
    this.updateCount();
    this.cancelAutoplay();
    if (autoplayMs <= 0) {
      this.setHint('Press Trace, or type your own sentence.');
      return;
    }
    this.hint.innerHTML = 'Tracing this example — or type your own <span class="bar" aria-hidden="true"><i></i></span>';
    const bar = this.hint.querySelector<HTMLElement>('.bar i');
    const start = performance.now();
    this.autoplayAt = start + autoplayMs;
    const tick = (now: number) => {
      if (!this.autoplayAt) return;
      if (bar) bar.style.transform = `scaleX(${Math.min(1, (now - start) / autoplayMs)})`;
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    this.timer = window.setTimeout(() => {
      this.autoplayAt = 0;
      cancelAnimationFrame(this.raf);
      this.submit();
    }, autoplayMs);
  }

  /** Show the sentence from its first letter (a long one is cut off at the end, not the start). */
  showStart(): void {
    try {
      this.input.setSelectionRange(0, 0);
    } catch {
      /* not focusable yet */
    }
    this.input.scrollLeft = 0;
  }

  /** A friendly note with example sentences to try (each a button that traces it). */
  offerExamples(message: string, examples: string[], onPick: (s: string) => void): void {
    this.hint.textContent = '';
    const p = document.createElement('span');
    p.className = 'composer__note';
    p.textContent = message;
    this.hint.appendChild(p);
    const row = document.createElement('span');
    row.className = 'composer__examples';
    for (const ex of examples) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = ex;
      b.addEventListener('click', () => {
        this.input.value = ex;
        this.showStart();
        this.updateCount();
        onPick(ex);
      });
      row.appendChild(b);
    }
    this.hint.appendChild(row);
  }

  cancelAutoplay(hint?: string): void {
    if (!this.autoplayAt) return;
    this.autoplayAt = 0;
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    this.setHint(hint ?? '');
  }

  get autoplayPending(): boolean {
    return this.autoplayAt > 0;
  }
}
