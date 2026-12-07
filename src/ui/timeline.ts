import { counterParts, type TimeMap } from '../data/timeline';

export interface TimelineHandlers {
  onScrub(p: number): void;
  onScrubEnd(): void;
  onTogglePause(): void;
  onSkip(): void;
}

/** Bottom timeline: big year counter, scrubbable track with era ticks, pause and skip. */
export class TimelineUI {
  private root = document.getElementById('timeline')!;
  private track = document.getElementById('track')!;
  private fill = document.getElementById('track-fill')!;
  private knob = document.getElementById('track-knob')!;
  private ticks = document.getElementById('ticks')!;
  private yearNum = document.getElementById('year-num')!;
  private yearEra = document.getElementById('year-era')!;
  private pauseBtn = document.getElementById('pause-btn') as HTMLButtonElement;
  private dragging = false;
  private lastText = '';

  constructor(h: TimelineHandlers) {
    const fromEvent = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    };
    this.track.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.track.setPointerCapture(e.pointerId);
      h.onScrub(fromEvent(e));
    });
    this.track.addEventListener('pointermove', (e) => this.dragging && h.onScrub(fromEvent(e)));
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false;
      h.onScrubEnd();
    };
    this.track.addEventListener('pointerup', end);
    this.track.addEventListener('pointercancel', end);
    this.track.addEventListener('keydown', (e) => {
      const cur = Number(this.track.getAttribute('aria-valuenow')) / 100;
      const step = e.shiftKey ? 0.1 : 0.02;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') h.onScrub(Math.min(1, cur + step));
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') h.onScrub(Math.max(0, cur - step));
      else if (e.key === 'Home') h.onScrub(0);
      else if (e.key === 'End') h.onScrub(1);
      else return;
      e.preventDefault();
      h.onScrubEnd();
    });
    this.pauseBtn.addEventListener('click', () => h.onTogglePause());
    document.getElementById('skip-btn')!.addEventListener('click', () => h.onSkip());
  }

  show(tm: TimeMap): void {
    this.root.hidden = false;
    const ticks = tm.ticks();
    // Phase 3 review B1: every tick is labelled fully; when the timeline crosses into BCE, CE years say "CE"
    // too, so "500" next to "500 BCE" cannot be misread
    const bce = ticks.some((t) => t.year < 1);
    const label = (y: number) => (y < 1 ? `${Math.abs(y)} BCE` : bce && y < 1500 ? `${y} CE` : String(y));
    this.ticks.innerHTML = ticks.map((t) => `<i style="left:${(t.p * 100).toFixed(2)}%">${label(t.year)}</i>`).join('');
    requestAnimationFrame(() => this.layoutTicks());
    if (!this.resizeBound) {
      this.resizeBound = true;
      window.addEventListener('resize', () => !this.root.hidden && this.layoutTicks());
    }
  }

  private resizeBound = false;

  /**
   * Phase 3 review B1: tick labels never print over each other, run past the track's ends (under the Pause
   * button) or reach the year counter: each label is placed within the track, and one that would come
   * within 10 px of a label already kept loses its text (its mark stays). The ends are kept first.
   */
  layoutTicks(): void {
    const items = [...this.ticks.querySelectorAll('i')] as HTMLElement[];
    if (!items.length) return;
    const tr = this.track.getBoundingClientRect();
    if (tr.width < 10) return;
    for (const el of items) el.classList.remove('is-quiet');
    const box = items.map((el) => {
      const p = parseFloat(el.style.left) / 100;
      const w = el.getBoundingClientRect().width;
      // centred on its mark, but kept inside the track
      const left = Math.min(Math.max(p * tr.width - w / 2, 0), tr.width - w);
      el.style.setProperty('--shift', `${(left - (p * tr.width - w / 2)).toFixed(1)}px`);
      return { el, l: left, r: left + w };
    });
    const order = [0, box.length - 1, ...box.map((_, i) => i).slice(1, -1)];
    const kept: { l: number; r: number }[] = [];
    for (const i of order) {
      const b = box[i];
      if (!b || kept.includes(b)) continue;
      if (kept.some((k) => b.l < k.r + 10 && b.r > k.l - 10)) b.el.classList.add('is-quiet');
      else kept.push(b);
    }
  }

  hide(): void {
    this.root.hidden = true;
  }

  setPaused(paused: boolean): void {
    this.pauseBtn.textContent = paused ? 'Play' : 'Pause';
    this.pauseBtn.setAttribute('aria-label', paused ? 'Play' : 'Pause');
  }

  render(p: number, year: number): void {
    const pct = (p * 100).toFixed(3) + '%';
    this.fill.style.width = pct;
    this.knob.style.left = pct;
    const [num, era] = counterParts(year);
    const text = num + era;
    if (text !== this.lastText) {
      this.yearNum.textContent = num;
      this.yearEra.textContent = era;
      this.lastText = text;
      this.track.setAttribute('aria-valuenow', String(Math.round(p * 100)));
      this.track.setAttribute('aria-valuetext', `${num} ${era}`);
    }
  }
}
