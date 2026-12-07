import { Vector3 } from 'three';
import gsap from 'gsap';

// lift-off tweens keep wall-clock pace at low frame rates (GSAP's default treats any gap over 0.5 s as 33 ms)
gsap.ticker.lagSmoothing(1000, 1000);
import type { ResolvedWord, Token } from '../data/types';
import { TimeMap } from '../data/timeline';
import type { Trails } from '../gl/trails';
import type { Labels } from '../gl/labels';
import type { Globe } from '../gl/globe';
import type { CameraRig } from '../gl/rig';
import type { Renderer } from '../gl/renderer';
import { latLonToVec3, vec3ToLatLon } from '../gl/geo';
import type { TimelineUI } from '../ui/timeline';
import type { SentenceLine } from '../ui/sentence';

export type Phase = 'idle' | 'lift' | 'migrate' | 'atlas';

export interface DirectorDeps {
  renderer: Renderer;
  rig: CameraRig;
  globe: Globe;
  trails: Trails;
  labels: Labels;
  timeline: TimelineUI;
  sentence: SentenceLine;
  reducedMotion: () => boolean;
  onAtlas(words: ResolvedWord[], tokens: Token[]): void;
  onPhase(phase: Phase): void;
  /** results: an end point of a content word is on the far side of the globe (true) or all are in view (false) */
  onHidden?(hidden: boolean): void;
}

const LONDON = { lat: 51.51, lon: -0.13 };

/** Fraction-of-viewport shift of the globe and a distance multiplier for each phase and screen shape. */
export function layoutFor(phase: Phase, card = false): { sx: number; sy: number; distScale: number } {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const aspect = W / H;
  const portrait = aspect < 0.85;
  // distance at which a radius-1 globe fits the narrower screen dimension
  const vf = (34 / 2) * (Math.PI / 180);
  const hf = Math.atan(Math.tan(vf) * aspect);
  const fit = 1 / Math.sin(Math.min(vf, hf) * 0.9);
  const distScale = Math.max(1, fit / 3.6);
  if (portrait) {
    if (phase === 'idle') return { sx: 0, sy: 0.12, distScale: distScale * 1.05 };
    if (phase === 'atlas') return { sx: 0, sy: -0.21, distScale };
    return { sx: 0, sy: 0.02, distScale };
  }
  if (phase === 'idle') return { sx: aspect > 1.2 ? 0.17 : 0.08, sy: 0, distScale };
  if (phase === 'atlas' && card && aspect > 1.2) return { sx: -0.02, sy: -0.1, distScale };
  if (phase === 'atlas') return { sx: aspect > 1.2 ? 0.2 : 0.06, sy: aspect > 1.2 ? 0.03 : 0.12, distScale };
  return { sx: 0, sy: 0.07, distScale };
}

const HALF_FOV_TAN = Math.tan((34 / 2) * (Math.PI / 180));
const angleBetween = (a: Vector3, b: Vector3) => Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
/** radius of the globe including its atmosphere glow, in globe units */
const DISC_R = 1.05;

export interface Rect { l: number; t: number; r: number; b: number }
/**
 * Where the globe goes on screen: centre shift (fractions of the viewport), the largest disc radius
 * that fits the free space (px), and the free rectangle's half width and height (px).
 */
export interface StageFrame {
  sx: number; sy: number; r: number; hw: number; hh: number;
  /** the free rectangle runs from one window side to the other (a phone held upright): the whole globe's
   *  empty left and right edges may then run past the window sides, see fitWhole */
  open?: boolean;
  /** the smallest radius (px) of the globe on screen at which its rim is out of sight on the left and on the
   *  right: past the window's edge, or well under a text panel. A close view is only used at or above it. */
  rim?: number;
}

function domRect(sel: string, gap = 10): Rect | null {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el || el.closest('[hidden]')) return null;
  const q = el.getBoundingClientRect();
  if (q.width < 1 || q.height < 1) return null;
  return { l: q.left - gap, t: q.top - gap, r: q.right + gap, b: q.bottom + gap };
}

function unionRect(sel: string, gap = 10): Rect | null {
  let u: Rect | null = null;
  document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
    if (el.closest('[hidden]')) return;
    const q = el.getBoundingClientRect();
    if (q.width < 1 || q.height < 1) return;
    u = u ? { l: Math.min(u.l, q.left), t: Math.min(u.t, q.top), r: Math.max(u.r, q.right), b: Math.max(u.b, q.bottom) } : { l: q.left, t: q.top, r: q.right, b: q.bottom };
  });
  const v = u as Rect | null;
  return v ? { l: v.l - gap, t: v.t - gap, r: v.r + gap, b: v.b + gap } : null;
}

const side = (c: Rect) => Math.min(c.r - c.l, c.b - c.t);

/** Shrinks `free` so it no longer overlaps `obs`, keeping whichever side leaves the biggest circle. */
export function carve(free: Rect, obs: Rect): Rect {
  if (obs.r <= free.l || obs.l >= free.r || obs.b <= free.t || obs.t >= free.b) return free;
  const cands: Rect[] = [
    { ...free, r: Math.min(free.r, obs.l) },
    { ...free, l: Math.max(free.l, obs.r) },
    { ...free, b: Math.min(free.b, obs.t) },
    { ...free, t: Math.max(free.t, obs.b) },
  ];
  return cands.reduce((a, c) => (side(c) > side(a) ? c : a));
}

/** Carves every obstacle, trying each order and keeping the one that leaves the biggest circle
 *  (one order can strand the globe in a corner, e.g. atlas panel + word card — review round 3). */
function carveAll(free: Rect, obs: Rect[]): Rect {
  const perms = (a: Rect[]): Rect[][] => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  let best = free;
  let bestSide = -1;
  for (const order of perms(obs)) {
    const f = order.reduce(carve, free);
    // prefer bigger circles; among near-equal ones, the one nearer the middle of the window
    if (side(f) > bestSide + 1) {
      best = f;
      bestSide = side(f);
    }
  }
  return best;
}

/** The largest circle that fits the viewport minus the text on screen in this phase. */
export function stageFrame(phase: Phase, W = window.innerWidth, H = window.innerHeight): StageFrame {
  const m = Math.max(12, Math.min(W, H) * 0.035);
  let free: Rect = { l: m, t: m, r: W - m, b: H - m };
  const obs: (Rect | null)[] = [domRect('.topbar .mark', 6)];
  // (review B5/B11: the gaps cover the solid bands under the sentence and above the timeline, so the globe is
  // never cut by them or drawn under the headline)
  if (phase === 'lift' || phase === 'migrate') obs.push(domRect('#sentence-line', 16), domRect('#timeline', 14)); // (owner review: tighter, for a larger whole globe)
  if (phase === 'atlas') obs.push(unionRect('#atlas > *', 14), domRect('#wordcard', 12));
  free = carveAll(free, obs.filter((o): o is Rect => !!o));
  const r = Math.max(40, side(free) / 2);
  const cx = (free.l + free.r) / 2;
  const cy = (free.t + free.b) / 2;
  const open = free.l <= m + 1 && free.r >= W - m - 1;
  return { sx: (cx - W / 2) / W, sy: (cy - H / 2) / H, r, hw: Math.max(40, (free.r - free.l) / 2), hh: Math.max(40, (free.b - free.t) / 2), open, rim: Math.max(cx - (free.l <= m + 1 ? 0 : free.l - RIM_UNDER), (free.r >= W - m - 1 ? W : free.r + RIM_UNDER) - cx) + 48 };
}

/** how far under a text panel's edge the globe's rim must lie to be out of sight (the panel's ground is solid there) */
const RIM_UNDER = 120;

/** Smallest radius of the region a camera shows, in degrees: a sentence that never leaves England
 *  still shows England and its neighbours, like a map (review round 3). */
export const MIN_REGION_DEG = 11;
/** Above this angular radius (radians) the paths are too spread for a regional view: show the whole globe. */
const WHOLE_GLOBE_SPAN = 1.15;

/**
 * Regional camera: frames the bounding region of `pts` tightly in the free rectangle `frame`, with a
 * minimum view of MIN_REGION_DEG around its middle. Close up, the globe may be bigger than the window.
 * When the points spread over too much of the globe, falls back to the whole disc inside the free
 * space (the round-2 rule). Returns the camera's lat/lon/distance.
 */
export function fitRegion(pts: Vector3[], frame: StageFrame, H = window.innerHeight, weights?: number[]): { lat: number; lon: number; dist: number; span: number; whole: boolean } {
  const sum = new Vector3();
  pts.forEach((p, i) => sum.addScaledVector(p, weights?.[i] ?? 1));
  const c = sum.lengthSq() > 1e-8 ? sum.normalize() : pts[0].clone().normalize();
  const e = new Vector3();
  const n = new Vector3();
  const basis = () => {
    e.set(0, 1, 0).cross(c);
    if (e.lengthSq() < 1e-8) e.set(1, 0, 0);
    e.normalize();
    n.copy(c).cross(e).normalize();
  };
  // centre on the middle of the bounding box (in the plane tangent to the globe), a few passes
  for (let k = 0; k < 3; k++) {
    basis();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      if (p.dot(c) < 0.05) continue;
      const x = p.dot(e), y = p.dot(n);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x0 > x1) break;
    c.addScaledVector(e, (x0 + x1) / 2).addScaledVector(n, (y0 + y1) / 2).normalize();
  }
  basis();
  let span = 0;
  const unit = new Vector3();
  for (const p of pts) span = Math.max(span, angleBetween(c, unit.copy(p).normalize()));
  const { lat: cLat, lon } = vec3ToLatLon(c);
  if (span > WHOLE_GLOBE_SPAN) {
    const fit = fitWhole(c, pts, frame, H);
    return { lat: fit.lat, lon: fit.lon, dist: fit.dist, span, whole: true };
  }
  // camera at distance d on the axis c: a point at (x, y, z) in (e, n, c) appears at screen angle
  // atan(x / (d - z)); it fits when that is within the free half-width (minus room for labels)
  const perPx = HALF_FOV_TAN / (H / 2);
  const padX = Math.min(110, frame.hw * 0.22);
  const padY = Math.min(46, frame.hh * 0.14);
  const tx = Math.max(20, frame.hw - padX) * perPx;
  const ty = Math.max(20, frame.hh - padY) * perPx;
  const m = (MIN_REGION_DEG * Math.PI) / 180;
  const virtual = [
    [Math.sin(m), 0, Math.cos(m)],
    [0, Math.sin(m), Math.cos(m)],
  ];
  const need = (list: number[][]) => {
    let d = 1.2;
    for (const [x, y, z] of list) {
      d = Math.max(d, z + Math.abs(x) / tx, z + Math.abs(y) / ty);
      // stay well clear of the limb, where points squash and labels crowd
      if (z > 0.2) d = Math.max(d, 1 / (z - 0.08));
    }
    return d;
  };
  const own = pts.map((p) => [p.dot(e), p.dot(n), p.dot(c)]);
  let dist = need([...own, ...virtual]);
  // Owner review: a close view reads as a map only while the globe's rim is out of sight. In a wide, short
  // window the camera used to stop half-way: the rim stood inside the window on both sides while the text bands
  // cut the globe's top and bottom, neither a map nor a globe. Now it is one or the other: the minimum region
  // may not pull the camera back past the distance at which the rim comes into sight, and when the routes
  // themselves need more than that, the whole globe is shown inside the free space.
  if (frame.rim) {
    const dRim = Math.sqrt(1 + (H / 2 / HALF_FOV_TAN / frame.rim) ** 2);
    const dOwn = need(own);
    if (dOwn > dRim) {
      const fit = fitWhole(c, pts, frame, H);
      return { lat: fit.lat, lon: fit.lon, dist: fit.dist, span, whole: true };
    }
    if (dist > dRim) dist = dRim;
  }
  return { lat: cLat, lon, dist: Math.min(dist, 12), span, whole: false };
}

/** Camera distance at which the whole globe (with its glow) is exactly `rPx` pixels in radius. */
export function discDistance(rPx: number, H = window.innerHeight): number {
  const tanA = (rPx * HALF_FOV_TAN) / (H / 2);
  const sinA = tanA / Math.sqrt(1 + tanA * tanA);
  return DISC_R / Math.min(0.999, sinA);
}

/**
 * Camera that keeps every point on the visible side, well away from the rim. It never comes closer
 * than `minDist` (the distance at which the whole disc fits its free space), so the globe is never cut
 * off by the window: "zooming in" happens by turning the globe, not by enlarging it past the screen.
 */
export function fitCamera(center: Vector3, pts: Vector3[], minDist: number, maxDist: number): { lat: number; lon: number; dist: number; theta: number } {
  const { lat: cLat, lon } = vec3ToLatLon(center);
  const polar = Math.abs(cLat) > 62;
  const lat = polar ? cLat : Math.min(36, Math.max(-30, cLat * 0.6));
  const axis = latLonToVec3(lat, lon);
  let theta = 0;
  for (const p of pts) theta = Math.max(theta, angleBetween(axis, p));
  const th = Math.min(theta, 1.2);
  let dist = minDist;
  // a point is on the visible side only while cos(angle) > 1/dist: keep a margin from the limb
  if (Math.cos(th) > 0.25) dist = Math.max(dist, 1 / (Math.cos(th) - 0.12));
  dist = Math.min(Math.max(maxDist, minDist), Math.max(minDist, dist));
  return { lat, lon, dist, theta };
}

/** How much bigger than the window's width the whole globe may be drawn on an upright phone (fitWhole). */
export const OPEN_OVERFLOW = 1.45;

/**
 * The whole-globe view. Normally the whole disc fits the free space (fitCamera's rule). Milestone 1: on an
 * upright phone that left a small globe between two empty bands, because the disc was sized to the screen's
 * width. There (`frame.open`) the globe is sized from where the routes are: it grows until the routes' points
 * on the near side fill the free rectangle, up to OPEN_OVERFLOW times the width, so only its empty left and
 * right edges run past the window sides; it never grows past the free height (the sentence and the timeline).
 */
export function fitWhole(center: Vector3, pts: Vector3[], frame: StageFrame, H = window.innerHeight): { lat: number; lon: number; dist: number; theta: number } {
  const units = pts.map((p) => p.clone().normalize());
  const whole = discDistance(frame.r, H);
  const f = fitCamera(center, units, whole, 12);
  if (!frame.open || frame.hh <= frame.hw || f.dist > whole + 1e-6) return f;
  const near = discDistance(Math.min(frame.hh, frame.hw * OPEN_OVERFLOW), H);
  const axis = latLonToVec3(f.lat, f.lon);
  const e = new Vector3();
  const n = new Vector3();
  // the routes' near-side points are put in the middle of the picture first (as fitRegion does): a route from
  // Mexico to England then sits across the middle, not from the rim to the centre, and the globe can grow
  let lat = f.lat, lon = f.lon;
  for (let k = 0; k < 2; k++) {
    e.set(0, 1, 0).cross(axis).normalize();
    n.copy(axis).cross(e).normalize();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of units) {
      if (p.dot(axis) < 0.1) continue;
      const x = p.dot(e), y = p.dot(n);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x0 > x1) break;
    const c = vec3ToLatLon(axis.clone().addScaledVector(e, (x0 + x1) / 2).addScaledVector(n, (y0 + y1) / 2).normalize());
    // (north stays up and the poles stay out of the middle, as in fitCamera)
    lat = Math.min(36, Math.max(-30, c.lat));
    lon = c.lon;
    latLonToVec3(lat, lon, 1, axis);
  }
  e.set(0, 1, 0).cross(axis).normalize();
  n.copy(axis).cross(e).normalize();
  const perPx = HALF_FOV_TAN / (H / 2);
  const tx = Math.max(20, frame.hw - Math.min(36, frame.hw * 0.2)) * perPx;
  const ty = Math.max(20, frame.hh - Math.min(40, frame.hh * 0.14)) * perPx;
  let dist = near;
  for (const p of pts) {
    const z = p.dot(axis);
    if (z < 0.1) continue; // on or past the rim: turning the globe shows it, not pulling back
    dist = Math.max(dist, z + Math.abs(p.dot(e)) / tx, z + Math.abs(p.dot(n)) / ty);
  }
  return { lat, lon, dist: Math.min(whole, dist), theta: f.theta };
}

/**
 * True when the last step of a content word with a journey is on the far side of the globe (or within 3° of
 * its rim) for a camera on `axis` at distance `dist`: the rim is acos(1 / dist) from the axis.
 */
export function hiddenEnds(words: ResolvedWord[], axis: Vector3, dist: number, shown: (i: number) => boolean = () => true): boolean {
  const rim = Math.acos(Math.min(1, 1 / Math.max(1.0001, dist))) - (3 * Math.PI) / 180;
  return words.some((w, i) => {
    if (w.isFunction || w.hops.length < 2 || !shown(i)) return false;
    const h = w.hops[w.hops.length - 1];
    return angleBetween(axis, latLonToVec3(h.lat, h.lon)) > rim;
  });
}

export class Director {
  phase: Phase = 'idle';
  words: ResolvedWord[] = [];
  tokens: Token[] = [];
  tm: TimeMap = new TimeMap([]);
  duration = 25;
  p = 0;
  playing = false;
  userPaused = false;
  private scrubbing = false;
  private arrivals: ReturnType<Trails['arrivals']> = [];
  private lift: gsap.core.Timeline | null = null;
  private center = new Vector3(0, 0, 1);
  private tmpV = new Vector3();
  private shift = { x: 0, y: 0 };
  private dots: HTMLElement[] = [];
  private runId = 0;

  constructor(private d: DirectorDeps) {
    this.applyLayout(true);
  }

  private setPhase(ph: Phase) {
    this.phase = ph;
    this.d.onPhase(ph);
  }

  /** true while a word card is open (the globe moves aside for it) */
  cardOpen = false;

  /** current on-screen frame for the globe (recomputed on layout changes, not every frame) */
  frame: StageFrame = { sx: 0, sy: 0, r: 300, hw: 300, hh: 300 };
  private avoid: Rect[] = [];
  private avoidAge = 0;
  private layoutAge = 0;

  applyLayout(immediate = false, over?: StageFrame): void {
    const L = over ?? (this.phase === 'idle' ? layoutFor('idle') : stageFrame(this.phase));
    this.frame = over ?? (this.phase === 'idle' ? { sx: L.sx, sy: L.sy, r: 300, hw: 300, hh: 300 } : (L as StageFrame));
    const r = this.d.renderer;
    if (immediate) {
      this.shift.x = L.sx;
      this.shift.y = L.sy;
      r.viewShift.set(L.sx, L.sy);
      r.updateViewOffset();
    } else {
      gsap.to(this.shift, {
        x: L.sx,
        y: L.sy,
        // eased at both ends, so the globe slides no faster than the camera re-zooms (it never
        // pokes past the window edge half-way through a move)
        duration: 1.5,
        ease: 'power2.inOut',
        overwrite: true,
        onUpdate: () => {
          r.viewShift.set(this.shift.x, this.shift.y);
          r.updateViewOffset();
        },
      });
    }
  }

  get distScale(): number {
    return layoutFor(this.phase).distScale;
  }

  /** Start a new sentence. */
  play(words: ResolvedWord[], tokens: Token[]): void {
    this.stop();
    this.cardOpen = false;
    const id = ++this.runId;
    this.words = words;
    this.tokens = tokens;
    this.tm = TimeMap.fromWords(words);
    // 8–14 s, by how many distinct languages the words pass through (unknown words add nothing)
    this.duration = TimeMap.duration(new Set(words.flatMap((w) => w.hops.slice(1).map((h) => h.lang))).size);
    this.d.trails.setWords(words, this.tm, this.duration);
    this.arrivals = this.d.trails.arrivals();
    this.d.labels.clear();
    this.d.labels.visible = true;
    this.p = 0;
    this.userPaused = false;
    this.d.timeline.setPaused(false);
    this.d.rig.drift = 0;
    this.d.rig.stiffness = 1.1;
    this.center.copy(latLonToVec3(LONDON.lat, LONDON.lon));

    if (this.d.reducedMotion()) {
      this.d.sentence.render(tokens, words);
      this.d.trails.visible = words.map(() => true);
      this.enterAtlas(true);
      return;
    }
    this.setPhase('lift');
    this.d.sentence.render(tokens, words);
    this.d.timeline.show(this.tm);
    this.applyLayout();
    // start on a close regional view of England, where every word begins
    const start = fitRegion([latLonToVec3(LONDON.lat, LONDON.lon)], this.frame);
    this.d.rig.setTarget(start.lat, start.lon, start.dist, true);
    this.startLift(id);
  }

  /** Each word dissolves into a point of light that flies from the sentence to England. */
  private startLift(id: number) {
    const spans = this.d.sentence.wordEls();
    const tl = gsap.timeline({
      delay: 0.05, // review round 2: lift-off starts within ~0.1 s of Trace / a share link
      onComplete: () => {
        if (id !== this.runId) return;
        this.setPhase('migrate');
        this.playing = !this.userPaused;
      },
    });
    const london = latLonToVec3(LONDON.lat, LONDON.lon, 1.004);
    this.words.forEach((w, i) => {
      const span = spans[i];
      const dot = document.createElement('div');
      dot.className = 'lift-dot' + (w.isFunction ? ' is-quiet' : '');
      document.body.appendChild(dot);
      this.dots.push(dot);
      const st = { t: 0 };
      let from = { x: 0, y: 0 };
      tl.add(
        gsap.to(st, {
          t: 1,
          duration: 0.5,
          ease: 'power2.inOut',
          onStart: () => {
            const r = span?.getBoundingClientRect();
            from = r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : { x: innerWidth / 2, y: 80 };
            span?.classList.add('is-lifted');
            dot.style.opacity = '1';
          },
          onUpdate: () => {
            const to = this.project(london);
            const t = st.t;
            // arc upwards a little on the way
            const x = from.x + (to.x - from.x) * t;
            const y = from.y + (to.y - from.y) * t - Math.sin(Math.PI * t) * 60;
            dot.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${1 - t * 0.5})`;
          },
          onComplete: () => {
            dot.remove();
            this.d.trails.visible[i] = true;
            this.d.globe.pulse(london, w.isFunction ? 0.35 : 0.6);
          },
        }),
        i * (this.words.length > 12 ? 0.012 : 0.02), // (the words lift almost together: the journey starts within about half a second)
      );
    });
    tl.add(() => {}, '+=0.05');
    this.lift = tl;
  }

  private project(v: Vector3): { x: number; y: number } {
    const s = this.tmpV.copy(v).project(this.d.renderer.camera);
    return { x: (s.x * 0.5 + 0.5) * innerWidth, y: (-s.y * 0.5 + 0.5) * innerHeight };
  }

  private finishLift() {
    if (this.lift) {
      this.lift.progress(1);
      this.lift.kill();
      this.lift = null;
    }
    for (const d of this.dots) d.remove();
    this.dots = [];
    this.d.trails.visible = this.words.map(() => true);
    this.d.sentence.wordEls().forEach((s) => s?.classList.add('is-lifted'));
    if (this.phase === 'lift') this.setPhase('migrate');
  }

  togglePause(): void {
    if (this.phase === 'atlas' || this.phase === 'idle') return;
    this.userPaused = !this.userPaused;
    this.playing = !this.userPaused && this.phase === 'migrate';
    if (this.lift) this.userPaused ? this.lift.pause() : this.lift.resume();
    this.d.timeline.setPaused(this.userPaused);
  }

  scrub(p: number): void {
    if (this.phase === 'idle' || this.phase === 'atlas') return;
    if (this.phase === 'lift') this.finishLift();
    this.scrubbing = true;
    this.playing = false;
    this.p = Math.min(0.999, Math.max(0, p));
  }

  scrubEnd(): void {
    this.scrubbing = false;
    this.playing = !this.userPaused;
  }

  skip(): void {
    if (this.phase === 'lift' || this.phase === 'migrate') {
      this.finishLift();
      this.enterAtlas(false);
    }
  }

  stop(): void {
    this.runId++;
    if (this.lift) { this.lift.kill(); this.lift = null; }
    for (const d of this.dots) d.remove();
    this.dots = [];
    this.playing = false;
    gsap.killTweensOf(this.d.trails);
  }

  reset(): void {
    this.stop();
    this.cardOpen = false;
    this.d.onHidden?.(false);
    this.d.trails.clear();
    this.d.labels.clear();
    this.d.timeline.hide();
    this.words = [];
    this.setPhase('idle');
    this.applyLayout();
    this.d.rig.drift = 3.2;
    this.d.rig.stiffness = 0.8;
    this.d.rig.setTarget(28, this.d.rig.lon, 4.6 * this.distScale, true);
  }

  enterAtlas(immediate: boolean): void {
    this.playing = false;
    this.p = 1;
    this.setPhase('atlas');
    this.d.timeline.hide();
    this.d.labels.visible = false;
    this.d.labels.hideAll();
    this.avoidAge = 0;
    this.d.trails.visible = this.words.map(() => true);
    if (immediate) this.d.trails.atlas = 1;
    else gsap.to(this.d.trails, { atlas: 1, duration: 1.6, ease: 'expo.out' });
    // the text panel is shown first, so the globe can be placed beside it, never under it
    this.d.onAtlas(this.words, this.tokens);
    this.applyLayout(immediate);
    this.frameAll(immediate);
  }

  /** Turn and pull back the camera so the paths (all of them, or one word's) are in view on the globe. */
  frameAll(immediate: boolean, onlyWord = -1): void {
    const card = onlyWord >= 0;
    this.cardOpen = card;
    this.applyLayout(immediate); // the word card or panel may have changed the free space
    const pts: Vector3[] = [];
    const arcs: Vector3[] = [];
    const sum = new Vector3();
    this.words.forEach((w, i) => {
      if (onlyWord >= 0 && i !== onlyWord) return;
      w.hops.forEach((h, j) => {
        const v = latLonToVec3(h.lat, h.lon);
        pts.push(v);
        // weight: content words and the far ends of chains count more than the shared English start
        sum.addScaledVector(v, (w.isFunction ? 0.4 : 1) * (j === 0 ? 0.3 : 1));
      });
      // the drawn lines bow to one side of the straight way between two stops: they are framed too
      arcs.push(...this.d.trails.routePoints(i, 6));
    });
    if (!pts.length) pts.push(latLonToVec3(LONDON.lat, LONDON.lon));
    if (sum.lengthSq() < 1e-6) sum.copy(pts[0]);
    // centre of the bounding region (midpoint of the two most distant nodes), pulled towards the weighted middle
    let a = pts[0], b = pts[0], best = -1;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
      const d = angleBetween(pts[i], pts[j]);
      if (d > best) { best = d; a = pts[i]; b = pts[j]; }
    }
    const all = [...pts, ...arcs];
    let fit: { lat: number; lon: number; dist: number; whole: boolean; span: number } = fitRegion(all, this.frame);
    if (fit.whole) {
      const mid = a.clone().add(b);
      const c = mid.lengthSq() > 1e-4 && best < 2.3 ? mid.normalize() : sum.normalize();
      const f = fitWhole(c, all, this.frame);
      fit = { ...f, whole: true, span: f.theta };
    }
    // Milestone 1: the results stay on the globe. When a content word's end point is on the far side, the page
    // says the globe can be turned (and choosing a word turns the globe to its route)
    if (this.phase === 'atlas') {
      const axis = latLonToVec3(fit.lat, fit.lon);
      this.d.onHidden?.(!card && hiddenEnds(this.words, axis, fit.dist, (i) => this.d.trails.visible[i] !== false));
    }
    this.d.rig.drift = 0; // Phase 3 item 2: no slow turn on the results: it carried nodes to the limb
    this.d.rig.stiffness = 2.0;
    // (Milestone 1: after turning the globe by hand, choosing a word turns it to that word at once)
    this.d.rig.release();
    this.d.rig.setTarget(fit.lat, fit.lon, fit.dist, true);
    if (immediate) this.d.rig.snap();
  }

  /** Per-frame update. */
  update(dt: number, time: number): void {
    const { trails, labels, timeline, sentence, rig, globe } = this.d;
    if (this.phase === 'idle') return;
    if (this.phase === 'migrate' && this.playing && !this.scrubbing) {
      this.p += dt / this.duration;
      if (this.p >= 1) {
        this.p = 1;
        trails.update(this.p, dt, time, true);
        this.enterAtlas(false);
        return;
      }
    }
    const forward = this.phase === 'migrate' && this.playing;
    trails.update(this.p, forward ? dt : 0, time, forward);
    if (this.phase === 'atlas') {
      // end-point labels (oldest form + language), kept clear of the text panel and word card
      if (this.avoidAge++ % 20 === 0) {
        this.avoid = [unionRect('#atlas > *', 6), domRect('#wordcard', 6), domRect('.topbar .mark', 4), domRect('#about-btn', 4)].filter((r): r is Rect => !!r);
      }
      // (owner review) the results text can change size after the globe was placed (fonts arriving, rows being
      // re-balanced): re-measure twice a second and frame again, unless the visitor is turning the globe
      if (this.layoutAge++ % 30 === 0 && !rig.userActive) {
        const f = stageFrame('atlas');
        if (Math.abs(f.r - this.frame.r) > 2 || Math.abs(f.sx - this.frame.sx) > 0.004 || Math.abs(f.sy - this.frame.sy) > 0.004) this.frameAll(false, this.cardOpen ? trails.selected : -1);
      }
      // with a word card open only that word's label stays (review round 4, item 5)
      labels.updateOrigins(trails, this.words, this.avoid, trails.selected, this.cardOpen);
      return;
    }

    // land pulses for recent arrivals
    const span = 1.4 / this.duration;
    for (const a of this.arrivals) {
      if (a.p > this.p) break;
      const age = this.p - a.p;
      if (age < span && forward && age < dt / this.duration + 1e-6) {
        globe.pulse(trails.hopPoint(a.word, a.hop), this.words[a.word].isFunction ? 0.5 : 1);
      }
    }
    labels.update(this.p, this.arrivals, trails, this.words, this.duration, true);
    timeline.render(this.p, this.tm.yearAt(this.p));
    sentence.update(trails.states);

    // the free space can change under us (fonts arriving, a phone's viewport settling, the sentence
    // wrapping differently): re-measure twice a second and re-place the globe if it moved
    if (this.layoutAge++ % 30 === 0) {
      const f = stageFrame(this.phase);
      if (Math.abs(f.r - this.frame.r) > 2 || Math.abs(f.sx - this.frame.sx) > 0.004 || Math.abs(f.sy - this.frame.sy) > 0.004) this.applyLayout();
    }

    // camera: a regional view of everywhere the words have been so far and where they are about to go;
    // it widens as journeys reach further (Europe -> the Mediterranean -> Asia)
    if (this.phase === 'migrate' && !this.d.reducedMotion()) {
      const look = 3.2 / this.duration;
      const pts: Vector3[] = [latLonToVec3(LONDON.lat, LONDON.lon)];
      const wts: number[] = [0.5];
      for (const a of this.arrivals) {
        if (a.p > this.p + look) break;
        if (!trails.visible[a.word]) continue;
        pts.push(trails.hopPoint(a.word, a.hop).normalize());
        wts.push(this.words[a.word].isFunction ? 0.4 : 1);
        // Milestone 1: the line to that stop bows sideways; it is kept in the picture too (it does not pull the centre)
        for (const v of trails.arcSamples(a.word, a.hop)) { pts.push(v); wts.push(0); }
      }
      const fit = fitRegion(pts, this.frame, window.innerHeight, wts);
      if (!fit.whole) {
        rig.stiffness = 1.6;
        rig.drift = 0;
        rig.setTarget(fit.lat, fit.lon, fit.dist);
        return;
      }
    }
    // whole-globe fallback: keep the active heads (and where they are flying to) inside the visible disc
    if (this.phase === 'migrate') {
      const sum = new Vector3();
      const pts: Vector3[] = [];
      const essential: Vector3[] = [];
      trails.states.forEach((s, i) => {
        if (!trails.visible[i]) return;
        const fn = this.words[i].isFunction ? 0.5 : 1;
        const recent = this.p - s.arrivedAt < 2.5 / this.duration;
        const w = (s.phase === 'moving' ? 1 : s.phase === 'resting' ? (recent ? 0.55 : 0.2) : s.phase === 'done' ? (recent ? 0.4 : 0.08) : 0.04) * fn;
        const v = s.pos.clone().normalize();
        sum.addScaledVector(v, w);
        if (w >= 0.2) pts.push(v);
        // flights in progress, and flights about to leave, steer the camera ahead of time
        const departing = s.phase === 'resting' && trails.departAt(i, s.hop) - this.p < 1.8 / this.duration;
        if (s.phase === 'moving' || departing) {
          const dest = trails.hopPoint(i, s.hop + 1).normalize();
          sum.addScaledVector(dest, w * 0.8);
          pts.push(dest);
          essential.push(v, dest);
        }
      });
      if (sum.lengthSq() > 1e-6) {
        sum.normalize();
        // moving heads and their destinations must stay well inside the disc: if one is more than
        // ~57° from the centre, turn the centre towards it (the waiting words can drift to the edge)
        for (let k = 0; k < 2; k++) {
          for (const e of essential) {
            const a = angleBetween(sum, e);
            if (a > 1.0) sum.lerp(e, (a - 1.0) / a).normalize();
          }
        }
        this.center.lerp(sum, 1 - Math.exp(-dt * 2.4)).normalize();
        const fit = fitWhole(this.center, pts, this.frame);
        rig.stiffness = 3.2; // (owner review: the pull-back from the close map to the whole globe is brisk, not a lingering half-zoom)
        rig.setTarget(fit.lat, fit.lon, fit.dist);
      }
    }
  }
}
