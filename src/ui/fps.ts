/** Dev-only frame-rate overlay, enabled with ?fps in the URL. */
export class FpsMeter {
  private el: HTMLDivElement | null = null;
  private frames = 0;
  private last = performance.now();
  fps = 60;
  /** rolling average used for automatic quality fallback */
  avg = 60;
  constructor(show: boolean) {
    if (show) {
      this.el = document.createElement('div');
      this.el.id = 'fps';
      this.el.style.cssText =
        'position:fixed;right:10px;bottom:10px;z-index:50;font:11px/1.2 "JetBrains Mono Variable",monospace;color:#6fe7ff;background:rgba(5,6,10,.7);padding:4px 7px;border-radius:3px;pointer-events:none';
      document.body.appendChild(this.el);
    }
  }
  tick(extra = ''): void {
    this.frames++;
    const now = performance.now();
    if (now - this.last >= 500) {
      this.fps = (this.frames * 1000) / (now - this.last);
      this.avg = this.avg * 0.7 + this.fps * 0.3;
      this.frames = 0;
      this.last = now;
      if (this.el) this.el.textContent = `${this.fps.toFixed(0)} fps ${extra}`;
    }
  }
}
