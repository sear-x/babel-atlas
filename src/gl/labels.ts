import { Vector3, type PerspectiveCamera } from 'three';
import { hopFormHtml } from '../ui/forms';
import type { ArrivalEvent, Trails } from './trails';
import { inSelection, type Hop, type ResolvedWord } from '../data/types';


interface LabelEl {
  el: HTMLDivElement;
  leader: HTMLDivElement;
  w: number;
  h: number;
  used: boolean;
  /** width and height with every form shown (labels shared by several words; review round 4) */
  wFull?: number;
  hFull?: number;
  wShort?: number;
  hShort?: number;
  /** where the label last sat, as an offset from its point: it stays there while that spot is still free, so
   *  labels do not hop from side to side as the globe is turned */
  off?: [number, number, boolean];
}

const LABEL_SECONDS = 4;
const MAX_LABELS = 7;

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** Phase 3 item 9: a step the sources give only as possible carries a question mark at its node */
const q = (h: Hop) => (h.uncertain ? '<i class="q" aria-label="uncertain">?</i>' : '');

/**
 * Phase 3 review B6: a gloss too long for a label is shortened at a clause or a word, never cut mid-word
 * with an ellipsis ("a detached hous…"); one that cannot be shortened sensibly is left out.
 */
export function shortGloss(g: string, max = 34): string {
  // (review B12: a gloss cut short in the source, "…parts; (fro", loses its unclosed bracket)
  const s = g.trim().replace(/\s*\([^)]*$/, '').replace(/[;,:]\s*$/, '').trim();
  if (s.length <= max) return s;
  const clause = s.split(/[;,(]/)[0].trim();
  if (clause.length >= 4 && clause.length <= max) return clause;
  const cut = s.slice(0, max + 1).replace(/\s+\S*$/, '').replace(/\s+(?:a|an|the|of|to|and|or|in|on|with|from|for)$/i, '').replace(/[,;:]$/, '');
  return cut.length >= 8 ? cut : '';
}

/** "and 3 more" (Phase 3 review B10: "+3" meant nothing to a visitor) */
const more = (n: number) => ` <i class="more">and ${n} more</i>`;

export function hopLabelHtml(h: Hop): string {
  if (h.rel === 'root') return `<b>${hopFormHtml(h, false)}</b>from the English word`;
  const recon = h.recon ? '<em>reconstructed</em>' : '';
  const g = h.gloss ? shortGloss(h.gloss) : '';
  const gloss = g ? `<q>${esc(g)}</q>` : '';
  return `<b>${hopFormHtml(h, false)}${q(h)}</b>${esc(h.langName)}${recon}${h.date ? `<span>${esc(h.date)}</span>` : ''}${gloss}`;
}

/**
 * One label for several words that reached the same language: "*meluks · *sumaz · *braudą
 * Proto-Germanic c. 500 BCE–200 CE" — instead of a stack of near-identical labels (review round 3).
 */
export function groupLabelHtml(hops: Hop[], maxForms = 4): string {
  if (hops.length === 1) return hopLabelHtml(hops[0]);
  const forms = [...new Map(hops.map((h) => [h.form, h])).values()];
  const list = forms.slice(0, maxForms).map((f) => `<bdi>${hopFormHtml(f, false)}</bdi>${q(f)}`).join(' · ') + (forms.length > maxForms ? more(forms.length - maxForms) : '');
  const dates = [...new Set(hops.map((h) => h.date))];
  // a specific year belongs to one word only: when the words disagree, show the language's period
  const date = dates.length === 1 ? dates[0] : hops.find((h) => !h.exact)?.date ?? '';
  return `<b>${list}</b>${esc(hops[0].langName)}${date ? `<span>${esc(date)}</span>` : ''}`;
}

/** Hop labels: "buef · Old French · c. 1100", placed next to arrivals without overlapping each other. */
export class Labels {
  private pool = new Map<string, LabelEl>();
  private v = new Vector3();
  private n = new Vector3();
  private camDir = new Vector3();
  visible = true;

  constructor(private root: HTMLElement, private camera: PerspectiveCamera) {
    // a label measured before its fonts arrived (or while hidden) has a stale size, and a stale width
    // lets a left-hand label hang off the window's edge: measure again once fonts finish loading
    document.fonts?.addEventListener?.('loadingdone', () => {
      for (const l of this.pool.values()) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; l.wFull = undefined; l.wShort = undefined; }
    });
  }

  hideAll(): void {
    for (const l of this.pool.values()) { l.el.style.opacity = '0'; l.leader.style.opacity = '0'; }
  }

  clear(): void {
    for (const l of this.pool.values()) { l.el.remove(); l.leader.remove(); }
    this.pool.clear();
  }

  private get(key: string, html: string, quiet: boolean): LabelEl {
    let l = this.pool.get(key);
    if (l && l.el.dataset.html !== html) {
      // a grouped label gained a word: refresh its text and size
      l.el.innerHTML = html;
      l.el.dataset.html = html;
      l.w = l.el.offsetWidth;
      l.h = l.el.offsetHeight;
      l.wFull = undefined;
    }
    if (l && l.w === 0) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
    if (!l) {
      const el = document.createElement('div');
      el.className = 'hop-label' + (quiet ? ' is-quiet' : '');
      el.innerHTML = html;
      el.dataset.html = html;
      const leader = document.createElement('div');
      leader.className = 'hop-leader';
      this.root.appendChild(leader);
      this.root.appendChild(el);
      l = { el, leader, w: el.offsetWidth, h: el.offsetHeight, used: false };
      this.pool.set(key, l);
    }
    return l;
  }

  /**
   * Atlas: one label per word at its oldest step ("茶 Middle Chinese"), stacked with leader lines so
   * labels never overlap each other or the text panels (`avoid`, screen rectangles).
   */
  updateOrigins(trails: Trails, words: ResolvedWord[], avoid: { l: number; t: number; r: number; b: number }[], selected: number, onlySelected = false): void {
    for (const l of this.pool.values()) l.used = false;
    const W = window.innerWidth;
    const H = window.innerHeight;
    this.camera.getWorldDirection(this.camDir);
    const placed: [number, number, number, number][] = avoid.map((a) => [a.l, a.t, a.r, a.b]);
    this.routes = this.screenRoutes(trails, words, W, H);
    this.measureMap(trails, words, W, H);
    this.anchors = [];
    // content words first (the selected one before all); words ending in the same language share one
    // label ("*sem- · *skub- +3 Proto-Indo-European"): every language is one point, so separate labels
    // would only stack up beside it
    const order = words.map((_, i) => i).sort((a, b) => (a === selected ? -1 : b === selected ? 1 : 0) || Number(words[a].isFunction) - Number(words[b].isFunction));
    const groups = new Map<string, number[]>();
    for (const i of order) {
      const w = words[i];
      // function words (the, and, of…) are left unlabelled: they all end in the same few PIE roots and only add clutter
      if (w.hops.length < 2 || w.isFunction || !trails.visible[i]) continue;
      const hop = w.hops[w.hops.length - 1];
      const key = hop.rel === 'root' ? 'en' : hop.lang;
      const g = groups.get(key);
      if (g) g.push(i);
      else groups.set(key, [i]);
    }
    // review B12: a label's width is capped: two forms, then "and N more" (all of them on hover)
    const maxForms = 2;
    let shown = 0;
    for (const [key, members] of groups) {
      if (shown >= 12) break;
      if (onlySelected && !members.some((m) => inSelection(words, selected, m))) continue;
      const i = members[0];
      const w = words[i];
      const j = w.hops.length - 1;
      const hop = w.hops[j];
      trails.hopPoint(i, j, this.v);
      this.n.copy(this.v).normalize();
      const facing = -this.n.dot(this.camDir);
      if (facing < 0.15) continue;
      const s = this.v.clone().project(this.camera);
      if (s.z > 1) continue;
      const x = (s.x * 0.5 + 0.5) * W;
      const y = (-s.y * 0.5 + 0.5) * H;
      // (review B12: an empty form would show as a doubled "· ·")
      const forms = [...new Map(members.map((m) => { const h = words[m].hops[words[m].hops.length - 1]; return [h.form, h] as const; })).values()].filter((f) => String(f.tr || f.form).trim());
      const join = (fs: typeof forms) => fs.map((f) => `<bdi>${hopFormHtml(f, false)}</bdi>${q(f)}`).join(' · ');
      const cut = forms.length > maxForms;
      // a shared label lists every form when there is room (or on hover); otherwise the first few and "+n"
      const list = cut ? `<span class="lf-short">${join(forms.slice(0, maxForms))}${more(forms.length - maxForms)}</span><span class="lf-full">${join(forms)}</span>` : join(forms);
      const l = this.get(`a:${key}`, `<b>${list}</b>${esc(hop.rel === 'root' ? 'English' : hop.langName)}`, false);
      l.el.classList.add('is-origin');
      let spot: [number, number, boolean] | null = null;
      if (cut) {
        // the short list always (review B12); the full list only on hover, over everything else
        if (l.wShort === undefined) {
          l.el.classList.remove('is-full');
          l.wShort = l.el.offsetWidth;
          l.hShort = l.el.offsetHeight;
        }
        l.w = l.wShort!;
        l.h = l.hShort!;
      }
      if (forms.length === 0 || this.crowded(x, y)) continue;
      spot = this.place(l, x, y, placed, W, H, 8, 8, this.inward(x, facing));
      if (!spot) continue;
      l.used = true;
      this.anchors.push([x, y]);
      shown++;
      // (a label of a word not selected is dimmed, but stays readable; review B10: no ghosts)
      const op = selected >= 0 && !members.some((m) => inSelection(words, selected, m)) ? 0.55 : 1;
      this.show(l, spot, x, y, op);
    }
    for (const l of this.pool.values()) if (!l.used) { l.el.style.opacity = '0'; l.leader.style.opacity = '0'; }
  }

  /**
   * Phase 2 item 12: a point close to the globe's edge gets its label on the inner side (towards the
   * globe's centre), so the label never hangs off the limb. Returns true for "put it on the left",
   * false for "on the right", undefined when the point is well inside the disc.
   */
  private inward(x: number, facing: number): boolean | undefined {
    if (facing > 0.55) return undefined;
    const c = this.v.clone().set(0, 0, 0).project(this.camera);
    return x > (c.x * 0.5 + 0.5) * window.innerWidth;
  }

  /** on-screen points along the visible routes: a label keeps off them where it can (Phase 3 item 3) */
  private routes: [number, number][] = [];
  private head: [number, number, number, number][] = [];
  private headAge = 0;
  private rp = new Vector3();
  private screenRoutes(trails: Trails, words: ResolvedWord[], W: number, H: number): [number, number][] {
    const out: [number, number][] = [];
    for (let i = 0; i < words.length; i++) {
      if (!trails.visible[i] || words[i].hops.length < 2) continue;
      for (const v of trails.routePoints(i)) {
        this.rp.copy(v);
        if (this.rp.clone().normalize().dot(this.camDir) > -0.05) continue; // behind the globe
        const s = this.rp.project(this.camera);
        if (s.z > 1) continue;
        out.push([(s.x * 0.5 + 0.5) * W, (-s.y * 0.5 + 0.5) * H]);
      }
    }
    return out;
  }

  /** every step's point on screen (labels keep off them) and the farthest a label may sit from its point */
  private nodes: [number, number][] = [];
  private maxD = 110;
  /** the globe's disc on screen */
  private disc: { x: number; y: number; r: number } | null = null;
  /** points that already carry a label: a point right beside one gets none (review B2: fewer labels in clusters) */
  private anchors: [number, number][] = [];
  private crowded(x: number, y: number): boolean {
    const R = Math.max(22, this.maxD * 0.3);
    return this.anchors.some(([ax, ay]) => Math.hypot(ax - x, ay - y) < R && Math.hypot(ax - x, ay - y) > 0.5);
  }
  private np = new Vector3();

  /** Phase 3 review B2: the points of every visible step, and the label distance limit for this map size */
  private measureMap(trails: Trails, words: ResolvedWord[], W: number, H: number): void {
    const nodes: [number, number][] = [];
    for (let i = 0; i < words.length; i++) {
      if (!trails.visible[i] || words[i].hops.length < 2) continue;
      for (let j = 1; j < words[i].hops.length; j++) {
        trails.hopPoint(i, j, this.np);
        if (this.np.clone().normalize().dot(this.camDir) > -0.1) continue;
        const s = this.np.project(this.camera);
        if (s.z > 1) continue;
        nodes.push([(s.x * 0.5 + 0.5) * W, (-s.y * 0.5 + 0.5) * H]);
      }
    }
    this.nodes = nodes;
    const d = this.camera.position.length();
    const r = (H / 2) / Math.tan((this.camera.fov * Math.PI) / 360) / Math.sqrt(Math.max(1e-3, d * d - 1));
    // review B6: labels stay on the globe's disc, never past its rim
    const c = this.np.set(0, 0, 0).project(this.camera);
    this.disc = { x: (c.x * 0.5 + 0.5) * W, y: (-c.y * 0.5 + 0.5) * H, r };
    this.maxD = Math.max(34, Math.min(110, 2 * r * 0.2));
  }

  /** First free spot next to (x, y), then stacked above/below; marks it as taken. */
  private place(l: LabelEl, x: number, y: number, placed: [number, number, number, number][], W: number, H: number, top: number, bottom: number, preferLeft?: boolean): [number, number, boolean] | null {
    let opts: [number, number, boolean][] = [
      [x + 12, y - l.h / 2, false],
      [x - 12 - l.w, y - l.h / 2, true],
      [x + 12, y - l.h - 6, false],
      [x + 12, y + 6, false],
      [x - 12 - l.w, y - l.h - 6, true],
      [x - 12 - l.w, y + 6, true],
    ];
    for (let k = 1; k <= 5; k++) {
      const dy = k * (l.h + 8);
      opts.push([x + 22, y - l.h / 2 - dy, false], [x + 22, y - l.h / 2 + dy, false], [x - 22 - l.w, y - l.h / 2 - dy, true], [x - 22 - l.w, y - l.h / 2 + dy, true]);
    }
    // narrow screens: a label wider than the room on either side sits above or below its point, slid
    // sideways to stay inside the window, joined to the point by a leader line
    const cx = Math.min(Math.max(8, x - l.w / 2), W - 8 - l.w);
    for (let k = 0; k <= 4; k++) {
      const dy = 14 + k * (l.h + 8);
      opts.push([cx, y - l.h - dy, false], [cx, y + dy, false]);
    }
    // near the limb: the inner side first (stable order otherwise)
    if (preferLeft !== undefined) opts = [...opts.filter((o) => o[2] === preferLeft && o[0] !== cx), ...opts.filter((o) => !(o[2] === preferLeft && o[0] !== cx))];
    const sticky: [number, number, boolean][] = l.off ? [[x + l.off[0], y + l.off[1], l.off[2]]] : [];
    const passes: [boolean, [number, number, boolean][]][] = [[false, sticky], [true, opts], [false, opts]];
    for (const [strict, list] of passes) for (const o of list) {
      const r: [number, number, number, number] = [o[0] - 3, o[1] - 3, o[0] + l.w + 3, o[1] + l.h + 3];
      if (strict && this.routes.some(([px, py]) => px > r[0] && px < r[2] && py > r[1] && py < r[3] && Math.hypot(px - x, py - y) > 14)) continue;
      if (r[0] < 8 || r[2] > W - 8 || r[1] < top || r[3] > H - bottom) continue;
      const D = this.disc;
      if (D && [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].some(([px, py]) => Math.hypot(px - D.x, py - D.y) > D.r + 2)) continue;
      if (placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
      // Phase 3 review B2: a label never covers a point of the map (its own or another word's step), in
      // either pass: a dot hidden under a label reads as a missing step
      if (this.nodes.some(([px, py]) => px > r[0] - 2 && px < r[2] + 2 && py > r[1] - 2 && py < r[3] + 2)) continue;
      // Phase 3 item 3, review B2: a label never drifts far from its point; the limit is in proportion to the
      // map (a fifth of the globe's or the flat sheet's smaller side, 34 to 110 px), and the label hangs on a
      // visible leader line whenever it does not touch its point
      const nx = Math.min(Math.max(x, o[0]), o[0] + l.w), ny = Math.min(Math.max(y, o[1]), o[1] + l.h);
      if (Math.hypot(nx - x, ny - y) > this.maxD) continue;
      placed.push(r);
      l.off = [o[0] - x, o[1] - y, o[2]];
      return o;
    }
    return null;
  }

  private show(l: LabelEl, spot: [number, number, boolean], x: number, y: number, op: number): void {
    // last guard: never let a label start off the window's left or right edge (800 x 600 review note)
    spot = [Math.max(8, Math.min(spot[0], window.innerWidth - 8 - l.w)), spot[1], spot[2]];
    // the leader ends at the label's nearest point to the dot
    const ax = Math.min(Math.max(x, spot[0]), spot[0] + l.w);
    const ay = Math.min(Math.max(y, spot[1]), spot[1] + l.h);
    // item G: every label hangs on a thin leader from a small ring at its point (only a label sitting on
    // its point would have none)
    // (Phase 3 review B2: the leader is drawn whenever the label does not touch its point, and clearly)
    // (review B10: a leader of a few pixels read as a stray dash before the label: none under 10 px)
    const far = Math.hypot(ax - x, ay - y) > 10;
    l.el.classList.toggle('has-leader', Math.hypot(ax - x, ay - y) > 10);
    if (far) {
      const len = Math.hypot(ax - x, ay - y);
      const ang = Math.atan2(ay - y, ax - x);
      l.leader.style.width = `${len.toFixed(1)}px`;
      l.leader.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${ang.toFixed(4)}rad)`;
    }
    l.el.classList.toggle('is-left', spot[2]);
    l.el.style.transform = `translate3d(${spot[0].toFixed(1)}px, ${spot[1].toFixed(1)}px, 0)`;
    l.el.style.opacity = op.toFixed(3);
    l.leader.style.opacity = far ? op.toFixed(3) : '0';
  }

  update(p: number, arrivals: ArrivalEvent[], trails: Trails, words: ResolvedWord[], durationS: number, showOrigins: boolean): void {
    for (const l of this.pool.values()) l.used = false;
    if (!this.visible) {
      for (const l of this.pool.values()) { l.el.style.opacity = '0'; l.leader.style.opacity = '0'; }
      return;
    }
    const W = window.innerWidth;
    const H = window.innerHeight;
    this.camera.getWorldDirection(this.camDir);
    const span = LABEL_SECONDS / durationS;
    // candidates: recent arrivals (newest first), then each word's oldest form once reached
    const recent = arrivals.filter((a) => p >= a.p && p - a.p <= span && trails.visible[a.word] && !words[a.word].isFunction).reverse();
    // words that reached the same language share one label (grouped by language; every language is one point)
    type Cand = { key: string; a: ArrivalEvent; items: ArrivalEvent[]; age: number; ageOld: number; origin: boolean };
    const cands: Cand[] = [];
    const byKey = new Map<string, Cand>();
    const add = (a: ArrivalEvent, origin: boolean) => {
      const lang = words[a.word].hops[a.hop].lang;
      const key = `${origin ? 'o' : 'g'}:${lang}`;
      const age = origin ? 0.5 : (p - a.p) / span;
      const c = byKey.get(key);
      if (c) {
        if (c.items.some((x) => x.word === a.word)) return;
        c.items.push(a);
        c.age = Math.min(c.age, age);
        c.ageOld = Math.max(c.ageOld, age);
        return;
      }
      const n: Cand = { key, a, items: [a], age, ageOld: age, origin };
      byKey.set(key, n);
      cands.push(n);
    };
    for (const a of recent.slice(0, MAX_LABELS * 3)) add(a, false);
    if (showOrigins) {
      for (const a of arrivals) {
        const w = words[a.word];
        if (a.hop !== w.hops.length - 1 || p < a.p || w.isFunction) continue;
        // a word whose oldest form is still in a recent label does not need a second one yet
        if (byKey.get(`g:${w.hops[a.hop].lang}`)?.items.some((x) => x.word === a.word)) continue;
        add(a, true);
      }
    }
    const placed: [number, number, number, number][] = [];
    // Phase 3 item 3: the headline sentence (every word box of it) is an obstacle during the flight too
    if (++this.headAge % 15 === 1) {
      this.head = [];
      for (const el of document.querySelectorAll('#sentence-line .w')) { const r = el.getBoundingClientRect(); if (r.width) this.head.push([r.left - 6, r.top - 4, r.right + 6, r.bottom + 6]); }
    }
    placed.push(...this.head);
    this.routes = this.screenRoutes(trails, words, W, H);
    if (this.headAge % 5 === 1) this.measureMap(trails, words, W, H);
    this.anchors = [];
    let shown = 0;
    for (const c of cands) {
      if (shown >= MAX_LABELS) break;
      const w = words[c.a.word];
      trails.hopPoint(c.a.word, c.a.hop, this.v);
      this.n.copy(this.v).normalize();
      let facing = -this.n.dot(this.camDir);
      // Phase 3 review B10: a point near the globe's edge gets no label rather than a ghost of one; (round 1 B12:
      // but a word's oldest form round the edge would leave its route unlabelled, chocolate from Nahuatl in
      // Mexico: that label goes where the route comes into full view, walking back along it)
      if (facing < 0.3) {
        if (!c.origin) continue;
        const pts = trails.routePoints(c.a.word, 1);
        let found = false;
        for (let k = pts.length - 1; k >= Math.floor(pts.length * 0.3); k--) {
          const f = -this.n.copy(pts[k]).normalize().dot(this.camDir);
          if (f >= 0.35) { this.v.copy(pts[k]); facing = f; found = true; break; }
        }
        if (!found) continue;
      }
      const s = this.v.clone().project(this.camera);
      if (s.z > 1) continue;
      const x = (s.x * 0.5 + 0.5) * W;
      const y = (-s.y * 0.5 + 0.5) * H;
      if (this.crowded(x, y)) continue;
      const l = this.get(c.key, groupLabelHtml(c.items.map((x) => words[x.word].hops[x.hop]), W < 600 ? 1 : 2), w.isFunction);
      const spot = this.place(l, x, y, placed, W, H, 60, 90, this.inward(x, facing));
      if (!spot) continue;
      l.used = true;
      this.anchors.push([x, y]);
      shown++;
      // full contrast for the whole life of the label; quick fades (in ~0.15 s, out ~0.3 s) only at
      // the very start and end, and near the globe's edge (where the point is about to go round the back)
      const fadeIn = Math.min(1, (c.ageOld * LABEL_SECONDS) / 0.15);
      const fadeOut = c.origin ? 1 : Math.min(1, ((1 - c.age) * LABEL_SECONDS) / 0.3);
      const op = Math.min(fadeIn, fadeOut);
      this.show(l, spot, x, y, op);
    }
    for (const [k, l] of this.pool) {
      if (!l.used) {
        if (this.pool.size > 60) { l.el.remove(); l.leader.remove(); this.pool.delete(k); }
        else { l.el.style.opacity = '0'; l.leader.style.opacity = '0'; }
      }
    }
  }
}
