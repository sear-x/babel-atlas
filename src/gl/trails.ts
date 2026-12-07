import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DoubleSide,
  Group,
  Mesh,
  OneFactor,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { inSelection, type ResolvedWord } from '../data/types';
import type { TimeMap } from '../data/timeline';
import { hash01 } from '../data/resolve';
import { angularDistance, arcPoints, latLonToVec3 } from './geo';
import { headFrag, headVert, trailFrag, trailVert } from './shaders/trails';
import { PALETTE } from './globe';
import { familyColor, wordFamily, wordInks } from '../ui/families';


/** Seconds a flight takes at most; the head rests at its last language until its next flight. */
const MAX_FLIGHT_S = 3.2;
/** words leave one after another: this far apart (seconds), and the last at most this long after the first */
const STAGGER_STEP_S = 0.35;
const STAGGER_MAX_S = 2.8;

export interface HeadState {
  word: number;
  pos: Vector3;
  /** 'moving' | 'resting' (waiting at a language) | 'done' (reached its oldest form) | 'idle' (no data) */
  phase: 'moving' | 'resting' | 'done' | 'idle';
  hop: number;
  /** progress at which the head last arrived somewhere */
  arrivedAt: number;
}

export interface ArrivalEvent {
  word: number;
  hop: number;
  p: number;
}

class WordTrail {
  mesh: Mesh | null = null;
  mat: ShaderMaterial | null = null;
  /** sample points per segment, for head positions */
  segs: Vector3[][] = [];
  /** arrival progress for each hop (hop 0 = 0) */
  arrive: number[] = [];
  /** departure progress for each segment */
  depart: number[] = [];
  head = new Vector3();
  /** sideways bow of this word's arcs, -1…1 */
  bow: number;
  famColor: Color;

  constructor(readonly w: ResolvedWord, tm: TimeMap, duration: number, res: Vector2, readonly quiet: boolean, ink?: string, bow?: number, lag?: number) {
    const hops = w.hops;
    this.bow = bow ?? (hash01(`${w.token.text}#${w.index}`) - 0.5) * 2;
    this.famColor = new Color(ink ?? familyColor(wordFamily(w)));
    // (owner review: words that pass through the same languages no longer hop at once at random moments: each
    // leaves a little after the word before it in the sentence; `lag` is that delay, as a share of the run)
    const jitter = lag ?? (hash01(w.token.text + w.index) - 0.5) * 0.018;
    this.arrive = hops.map((h, i) => (i === 0 ? 0 : Math.min(0.985, Math.max(0.004, tm.progressAt(h.year) + jitter))));
    for (let i = 1; i < this.arrive.length; i++) if (this.arrive[i] <= this.arrive[i - 1]) this.arrive[i] = this.arrive[i - 1] + 0.004;
    const maxFlight = MAX_FLIGHT_S / duration;
    for (let i = 0; i < hops.length - 1; i++) {
      const span = this.arrive[i + 1] - this.arrive[i];
      this.depart.push(this.arrive[i + 1] - Math.min(span, maxFlight));
    }
    latLonToVec3(hops[0].lat, hops[0].lon, 1.004, this.head);
    if (hops.length < 2) return;

    // build one ribbon along all segments
    const pts: Vector3[] = [];
    const us: number[] = [];
    const ages: number[] = [];
    const dashes: number[] = [];
    for (let k = 0; k < hops.length - 1; k++) {
      const a = hops[k];
      const b = hops[k + 1];
      const ang = angularDistance(a.lat, a.lon, b.lat, b.lon);
      const n = Math.round(Math.min(90, 18 + ang * 70));
      // words sharing a path bow slightly to either side, so a bundle reads as several streams
      const seg = arcPoints(a.lat, a.lon, b.lat, b.lon, n, 1.004, this.bow);
      this.segs.push(seg);
      const ya = tm.progressAt(a.year);
      const yb = tm.progressAt(b.year);
      seg.forEach((p, i) => {
        if (k > 0 && i === 0) return; // shared with previous segment end
        const t = i / (n - 1);
        pts.push(p);
        us.push(k + t);
        ages.push(ya + (yb - ya) * t);
        // bit 1: borrowed (dashed); bit 2: uncertain or "modelled on" (fainter); bit 4: "ultimately" (dotted, elided)
        dashes.push((b.rel === 'bor' || b.rel === 'cal' ? 1 : 0) + (b.uncertain || b.rel === 'cal' ? 2 : 0) + (b.ultimately ? 4 : 0));
      });
    }
    const N = pts.length;
    const pos = new Float32Array(N * 2 * 3);
    const prev = new Float32Array(N * 2 * 3);
    const next = new Float32Array(N * 2 * 3);
    const side = new Float32Array(N * 2);
    const aU = new Float32Array(N * 2);
    const aS = new Float32Array(N * 2);
    const aAge = new Float32Array(N * 2);
    const aDash = new Float32Array(N * 2);
    let s = 0;
    for (let i = 0; i < N; i++) {
      if (i > 0) s += pts[i].distanceTo(pts[i - 1]);
      const p = pts[i];
      const pr = pts[Math.max(0, i - 1)];
      const nx = pts[Math.min(N - 1, i + 1)];
      for (let j = 0; j < 2; j++) {
        const o = i * 2 + j;
        pos.set([p.x, p.y, p.z], o * 3);
        prev.set([pr.x, pr.y, pr.z], o * 3);
        next.set([nx.x, nx.y, nx.z], o * 3);
        side[o] = j === 0 ? -1 : 1;
        aU[o] = us[i];
        aS[o] = s;
        aAge[o] = ages[i];
        aDash[o] = dashes[i];
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aPrev', new BufferAttribute(prev, 3));
    g.setAttribute('aNext', new BufferAttribute(next, 3));
    g.setAttribute('aSide', new BufferAttribute(side, 1));
    g.setAttribute('aU', new BufferAttribute(aU, 1));
    g.setAttribute('aS', new BufferAttribute(aS, 1));
    g.setAttribute('aAge', new BufferAttribute(aAge, 1));
    g.setAttribute('aDash', new BufferAttribute(aDash, 1));
    g.setIndex(idx);
    this.mat = new ShaderMaterial({
      vertexShader: trailVert,
      fragmentShader: trailFrag,
      uniforms: {
        uRes: { value: res },
        uWidth: { value: quiet ? 2.0 : 2.8 },
        uSeed: { value: hash01(w.token.text + '#pen' + w.index) },
        uHead: { value: 0 },
        uTail: { value: 1.5 },
        uDone: { value: 0 },
        uNow: { value: PALETTE.wet },
        uDeep: { value: PALETTE.deep },
        uFamily: { value: this.famColor },
        uAtlas: { value: 0 },
        uOpacity: { value: quiet ? 0.6 : 1 },
        uResidue: { value: 0.16 },
        uHighlight: { value: 0 },
        uTime: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneFactor,
    });
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  /** head position in hop units for progress p (eased flights, rests in between) */
  headAt(p: number): { u: number; phase: HeadState['phase']; hop: number; arrivedAt: number } {
    const n = this.w.hops.length;
    if (n < 2) return { u: 0, phase: 'idle', hop: 0, arrivedAt: 0 };
    for (let k = 0; k < n - 1; k++) {
      if (p < this.depart[k]) return { u: k, phase: 'resting', hop: k, arrivedAt: this.arrive[k] };
      if (p < this.arrive[k + 1]) {
        const t = (p - this.depart[k]) / (this.arrive[k + 1] - this.depart[k] || 1);
        return { u: k + easeInOut(t), phase: 'moving', hop: k, arrivedAt: this.arrive[k] };
      }
    }
    return { u: n - 1, phase: 'done', hop: n - 1, arrivedAt: this.arrive[n - 1] };
  }

  pointAt(u: number, out: Vector3): Vector3 {
    if (!this.segs.length) return out.copy(this.head);
    const k = Math.min(this.segs.length - 1, Math.floor(u));
    const t = Math.min(1, u - k);
    const seg = this.segs[k];
    const f = t * (seg.length - 1);
    const i = Math.floor(f);
    const j = Math.min(seg.length - 1, i + 1);
    return out.copy(seg[i]).lerp(seg[j], f - i);
  }
}

function easeInOut(t: number): number {
  // cubic in-out: gentle lift-off, soft landing
  const c = Math.min(1, Math.max(0, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

const MAX_SPARKS = 1400;

export class Trails {
  readonly group = new Group();
  private trails: WordTrail[] = [];
  private headsGeom = new BufferGeometry();
  private heads: Points;
  private headPos = new Float32Array(0);
  private headSize = new Float32Array(0);
  private headBright = new Float32Array(0);
  private headColor = new Float32Array(0);
  private sparkGeom = new BufferGeometry();
  private sparkPos = new Float32Array(MAX_SPARKS * 3);
  private sparkVel = new Float32Array(MAX_SPARKS * 3);
  private sparkLife = new Float32Array(MAX_SPARKS);
  private sparkSize = new Float32Array(MAX_SPARKS);
  private sparkBright = new Float32Array(MAX_SPARKS);
  private sparkColor = new Float32Array(MAX_SPARKS * 3);
  private sparkNext = 0;
  private headMat: ShaderMaterial;
  readonly states: HeadState[] = [];
  readonly res = new Vector2(1, 1);
  /** which words have finished lifting off (their head is visible) */
  visible: boolean[] = [];
  private tmp = new Vector3();
  private tmp2 = new Vector3();

  atlas = 0;
  selected = -1;
  private words: ResolvedWord[] = [];
  /** word i is the selected word or a part of the same compound */
  private isSel(i: number): boolean {
    return inSelection(this.words, this.selected, i);
  }

  constructor(pixelRatio: number) {
    this.headMat = new ShaderMaterial({
      vertexShader: headVert,
      fragmentShader: headFrag,
      uniforms: { uPixelRatio: { value: pixelRatio } },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.heads = new Points(this.headsGeom, this.headMat);
    this.heads.frustumCulled = false;
    this.heads.renderOrder = 5;
    this.group.add(this.heads);
    this.sparkGeom.setAttribute('position', new BufferAttribute(this.sparkPos, 3));
    this.sparkGeom.setAttribute('aSize', new BufferAttribute(this.sparkSize, 1));
    this.sparkGeom.setAttribute('aBright', new BufferAttribute(this.sparkBright, 1));
    this.sparkGeom.setAttribute('aColor', new BufferAttribute(this.sparkColor, 3));
    const sparks = new Points(this.sparkGeom, this.headMat);
    sparks.frustumCulled = false;
    sparks.renderOrder = 4;
    this.group.add(sparks);
  }

  setPixelRatio(pr: number): void {
    this.headMat.uniforms.uPixelRatio.value = pr;
  }

  clear(): void {
    for (const t of this.trails) {
      if (t.mesh) {
        this.group.remove(t.mesh);
        t.mesh.geometry.dispose();
        t.mat?.dispose();
      }
    }
    this.trails = [];
    this.states.length = 0;
    this.sparkLife.fill(0);
    this.sparkBright.fill(0);
    (this.sparkGeom.attributes.aBright as BufferAttribute).needsUpdate = true;
    this.headsGeom.setDrawRange(0, 0);
  }

  setWords(words: ResolvedWord[], tm: TimeMap, duration: number): void {
    this.clear();
    this.selected = -1;
    this.words = words;
    this.atlas = 0;
    // review round 4: each word its own shade of its family's ink, and words that share a route fanned
    // evenly to either side of it (not at random), so a bundle of same-family paths can be followed
    const inks = wordInks(words);
    const routes = new Map<string, number[]>();
    words.forEach((w, i) => {
      const r = w.hops.map((h) => h.lang).join('>');
      routes.set(r, [...(routes.get(r) ?? []), i]);
    });
    const bows: (number | undefined)[] = words.map(() => undefined);
    for (const idx of routes.values()) if (idx.length > 1) idx.forEach((wi, k) => (bows[wi] = (k / (idx.length - 1)) * 2 - 1));
    // sentence order: the first word with a journey leaves first, the next about a third of a second later
    const movers = words.map((w, i) => (w.hops.length > 1 ? i : -1)).filter((i) => i >= 0);
    const spread = Math.min(STAGGER_MAX_S, STAGGER_STEP_S * Math.max(0, movers.length - 1)) / duration;
    const lags = words.map((_, i) => { const k = movers.indexOf(i); return k < 0 || movers.length < 2 ? 0 : (k / (movers.length - 1) - 0.5) * spread; });
    this.trails = words.map((w, i) => new WordTrail(w, tm, duration, this.res, w.isFunction, inks[i], bows[i], lags[i]));
    for (const t of this.trails) if (t.mesh) this.group.add(t.mesh);
    const n = words.length;
    this.headPos = new Float32Array(n * 3);
    this.headSize = new Float32Array(n);
    this.headBright = new Float32Array(n);
    this.headColor = new Float32Array(n * 3);
    this.headsGeom = new BufferGeometry();
    this.headsGeom.setAttribute('position', new BufferAttribute(this.headPos, 3));
    this.headsGeom.setAttribute('aSize', new BufferAttribute(this.headSize, 1));
    this.headsGeom.setAttribute('aBright', new BufferAttribute(this.headBright, 1));
    this.headsGeom.setAttribute('aColor', new BufferAttribute(this.headColor, 3));
    this.heads.geometry = this.headsGeom;
    this.visible = words.map(() => false);
    this.states.length = 0;
    words.forEach((_, i) => this.states.push({ word: i, pos: new Vector3(), phase: 'idle', hop: 0, arrivedAt: 0 }));
  }

  /** Every arrival (word, hop, progress), sorted by time — used for labels and pulses. */
  arrivals(): ArrivalEvent[] {
    const out: ArrivalEvent[] = [];
    this.trails.forEach((t, w) => t.arrive.forEach((p, hop) => hop > 0 && out.push({ word: w, hop, p })));
    return out.sort((a, b) => a.p - b.p);
  }

  /** progress at which a word leaves the given hop (1 if it never does) */
  departAt(word: number, hop: number): number {
    const t = this.trails[word];
    return t && hop < t.depart.length ? t.depart[hop] : 1;
  }

  /** Phase 3 item 3: points along a word's drawn route (every `step`-th point of each arc), for the label layout. */
  routePoints(word: number, step = 4): Vector3[] {
    const t = this.trails[word];
    if (!t) return [];
    const out: Vector3[] = [];
    for (const seg of t.segs) for (let k = 0; k < seg.length; k += step) out.push(seg[k]);
    return out;
  }

  /** Milestone 1: points along the one arc that ends at `hop` (every `step`-th point), for the camera's framing. */
  arcSamples(word: number, hop: number, step = 6): Vector3[] {
    const seg = this.trails[word]?.segs[hop - 1];
    if (!seg) return [];
    const out: Vector3[] = [];
    for (let k = step; k < seg.length - 1; k += step) out.push(seg[k]);
    return out;
  }

  hopPoint(word: number, hop: number, out = new Vector3()): Vector3 {
    const t = this.trails[word];
    if (!t || hop === 0 || !t.segs.length) return out.copy(t ? t.head : out);
    const seg = t.segs[Math.min(hop - 1, t.segs.length - 1)];
    return out.copy(seg[seg.length - 1]);
  }

  /**
   * Set the animation to progress p ∈ [0,1]. Everything visible is a function of p, so scrubbing
   * and skipping are exact. `forward` enables spark emission.
   */
  update(p: number, dt: number, time: number, forward: boolean): void {
    const atlas = this.atlas;
    this.trails.forEach((t, i) => {
      const st = this.states[i];
      const h = t.headAt(p);
      st.phase = h.phase;
      st.hop = h.hop;
      st.arrivedAt = h.arrivedAt;
      t.pointAt(h.u, st.pos);
      const vis = this.visible[i];
      if (t.mat) {
        const u = t.mat.uniforms;
        u.uHead.value = vis ? h.u : -1;
        u.uDone.value = h.phase === 'done' ? Math.min(1, (p - h.arrivedAt) * 8) : 0;
        u.uAtlas.value = atlas;
        // the settled ink line stays clearly visible (it is the map being drawn), stronger in the atlas
        u.uResidue.value = 0.42 + atlas * 0.5;
        u.uTail.value = 0.9 * (1 - atlas * 0.94);
        u.uTime.value = time;
        u.uHighlight.value = this.selected < 0 ? 0 : this.isSel(i) ? 1 : -1;
        u.uOpacity.value = (t.quiet ? 0.62 : 1) * (this.selected >= 0 && !this.isSel(i) ? 0.28 : 1);
      }
      // head sprite
      const fam = t.famColor;
      const timeCol = PALETTE.wet.clone().lerp(PALETTE.deep, Math.min(1, p * 1.4));
      const col = timeCol.lerp(fam, atlas);
      this.headColor.set([col.r, col.g, col.b], i * 3);
      this.headPos.set([st.pos.x, st.pos.y, st.pos.z], i * 3);
      const base = t.quiet ? 0.6 : 1;
      let bright = 0;
      let size = 0;
      if (vis) {
        const since = (p - h.arrivedAt) * 30; // ~seconds-ish scale for the landing flare
        const flare = h.hop > 0 ? Math.exp(-Math.max(0, since) * 2.2) : 0;
        // the nib: a small bright point while drawing, a quiet dot of ink while waiting (item G)
        if (h.phase === 'moving') { bright = 1.0; size = 8; }
        else if (h.phase === 'resting' && h.hop === 0) { bright = 0.18; size = 5; }
        else if (h.phase === 'resting') { bright = 0.4 + flare * 0.45; size = 6 + flare * 3; }
        else if (h.phase === 'done') { bright = 0.4 + flare * 0.45; size = 6 + flare * 3; }
        else { bright = 0.3; size = 6; }
        if (this.selected >= 0 && !this.isSel(i)) bright *= 0.3;
      }
      this.headBright[i] = bright * base * (1 - atlas * 0.35);
      this.headSize[i] = size * (t.quiet ? 0.8 : 1);
      // a pen sheds no sparks: only the faintest fleck of ink now and then (item G)
      if (forward && vis && h.phase === 'moving' && dt > 0 && !t.quiet) this.emit(st.pos, t, h.u, col, dt * 0.12);
    });

    // heads sharing a spot (several words waiting in England or Rome) would add up to one white blob:
    // dim and shrink each by how many share it, so the group stays as bright as about one point
    const n = this.trails.length;
    for (let i = 0; i < n; i++) {
      if (!this.visible[i]) continue;
      let share = 0;
      for (let j = 0; j < n; j++) {
        if (!this.visible[j]) continue;
        const dx = this.headPos[i * 3] - this.headPos[j * 3];
        const dy = this.headPos[i * 3 + 1] - this.headPos[j * 3 + 1];
        const dz = this.headPos[i * 3 + 2] - this.headPos[j * 3 + 2];
        if (dx * dx + dy * dy + dz * dz < 0.045 * 0.045) share++;
      }
      if (share > 1) {
        this.headBright[i] /= Math.pow(share, 0.8);
        this.headSize[i] /= Math.pow(share, 0.3);
      }
    }
    this.headsGeom.setDrawRange(0, this.trails.length);
    for (const k of ['position', 'aSize', 'aBright', 'aColor']) (this.headsGeom.attributes[k] as BufferAttribute).needsUpdate = true;
    this.stepSparks(dt);
  }

  private emit(pos: Vector3, t: WordTrail, u: number, col: Color, dt: number) {
    const count = Math.random() < dt * (t.quiet ? 22 : 46) ? 1 + (Math.random() < 0.3 ? 1 : 0) : 0;
    t.pointAt(Math.max(0, u - 0.02), this.tmp2);
    const dir = this.tmp.copy(pos).sub(this.tmp2);
    for (let c = 0; c < count; c++) {
      const i = this.sparkNext++ % MAX_SPARKS;
      this.sparkPos.set([pos.x, pos.y, pos.z], i * 3);
      const out = pos.clone().normalize();
      const v = new Vector3((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08)
        .add(out.multiplyScalar(0.02 + Math.random() * 0.03))
        .addScaledVector(dir, -2.5);
      this.sparkVel.set([v.x, v.y, v.z], i * 3);
      this.sparkLife[i] = 0.6 + Math.random() * 0.8;
      this.sparkSize[i] = 2 + Math.random() * 2;
      this.sparkColor.set([col.r, col.g, col.b], i * 3);
    }
  }

  private stepSparks(dt: number) {
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (this.sparkLife[i] <= 0) { this.sparkBright[i] = 0; continue; }
      this.sparkLife[i] -= dt;
      const f = Math.exp(-dt * 2.2);
      this.sparkVel[i * 3] *= f;
      this.sparkVel[i * 3 + 1] *= f;
      this.sparkVel[i * 3 + 2] *= f;
      this.sparkPos[i * 3] += this.sparkVel[i * 3] * dt;
      this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
      this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
      this.sparkBright[i] = Math.max(0, this.sparkLife[i]) * 0.5;
    }
    for (const k of ['position', 'aBright', 'aSize', 'aColor']) (this.sparkGeom.attributes[k] as BufferAttribute).needsUpdate = true;
  }

  get count(): number {
    return this.trails.length;
  }

  wordOf(i: number): ResolvedWord {
    return this.trails[i].w;
  }
}
