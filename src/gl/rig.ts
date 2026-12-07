import type { PerspectiveCamera } from 'three';
import { latLonToVec3, lerpAngle } from './geo';

/**
 * Camera that orbits the globe. Programmatic targets (lat, lon, distance) are approached with
 * critically damped smoothing — no sudden cuts. Drag rotates, wheel/pinch zooms; after the visitor
 * touches it, choreography waits a few seconds before taking the camera back.
 */
export class CameraRig {
  lat = 30;
  lon = 10;
  dist = 4.6;
  target = { lat: 30, lon: 10, dist: 4.6 };
  /** degrees per second of idle drift while no target is being chased */
  drift = 0;
  /** responsiveness of the follow (higher = snappier) */
  stiffness = 1.6;
  minDist = 1.2;
  maxDist = 12;
  userHoldUntil = 0;
  private vLat = 0;
  private vLon = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchStart = 0;
  private pinchDist = 0;
  enabled = true;

  constructor(private camera: PerspectiveCamera, private el: HTMLElement) {
    el.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove, { passive: true });
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
  }

  get userActive(): boolean {
    return performance.now() < this.userHoldUntil;
  }

  private hold() {
    this.userHoldUntil = performance.now() + 4500;
  }

  private onDown = (e: PointerEvent) => {
    if (!this.enabled) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.el.setPointerCapture?.(e.pointerId);
    this.el.classList.add('is-grabbing');
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchDist = this.dist;
    }
    this.hold();
  };

  private onMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchStart > 0) this.dist = this.target.dist = clamp((this.pinchDist * this.pinchStart) / d, this.minDist, this.maxDist);
    } else {
      const k = (0.11 * (this.dist - 0.9)) / 2.5;
      this.vLon = -dx * k * 6;
      this.vLat = dy * k * 6;
      this.lon -= dx * k;
      this.lat = clamp(this.lat + dy * k, -75, 80);
      this.target.lat = this.lat;
      this.target.lon = this.lon;
    }
    this.hold();
  };

  private onUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinchStart = 0;
    if (!this.pointers.size) this.el.classList.remove('is-grabbing');
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.enabled) return;
    e.preventDefault();
    this.dist = this.target.dist = clamp(this.dist * Math.exp(e.deltaY * 0.0012), this.minDist, this.maxDist);
    this.hold();
  };

  /** Ends the pause after a drag or flick, so a move the visitor just asked for (choosing a word) starts at once. */
  release(): void {
    this.userHoldUntil = 0;
    this.vLat = this.vLon = 0;
  }

  setTarget(lat: number, lon: number, dist: number, force = false): void {
    if (this.userActive && !force) return;
    this.target.lat = clamp(lat, -70, 75);
    this.target.lon = lon;
    this.target.dist = clamp(dist, this.minDist, this.maxDist);
  }

  /** Jump without easing (reduced motion). */
  snap(): void {
    this.lat = this.target.lat;
    this.lon = this.target.lon;
    this.dist = this.target.dist;
  }

  update(dt: number): void {
    const dragging = this.pointers.size > 0;
    if (!dragging) {
      if (this.userActive) {
        // inertia after a flick
        this.lon += this.vLon * dt;
        this.lat = clamp(this.lat + this.vLat * dt, -75, 80);
        const f = Math.exp(-dt * 3.2);
        this.vLon *= f;
        this.vLat *= f;
        this.target.lat = this.lat;
        this.target.lon = this.lon;
      } else {
        this.target.lon += this.drift * dt;
        const t = 1 - Math.exp(-dt * this.stiffness);
        this.lat += (this.target.lat - this.lat) * t;
        this.lon = lerpAngle(this.lon, this.target.lon, t);
        this.dist += (this.target.dist - this.dist) * t;
      }
    }
    latLonToVec3(this.lat, this.lon, this.dist, this.camera.position);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, 0);
  }
}

function clamp(v: number, a: number, b: number) {
  return Math.min(b, Math.max(a, v));
}
