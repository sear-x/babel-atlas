// Milestone 1: the globe's framing on tablets and phones (src/scene/choreography.ts). Pure camera maths:
// a camera on the axis (lat, lon) at a distance shows a point p at screen offset p·e / (dist − p·axis).
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { arcPoints, latLonToVec3 } from '../src/gl/geo';
import { OPEN_OVERFLOW, discDistance, fitRegion, fitWhole, hiddenEnds, type StageFrame } from '../src/scene/choreography';
import type { ResolvedWord } from '../src/data/types';

const PER_PX = (H: number) => Math.tan((17 * Math.PI) / 180) / (H / 2);
/** screen offset (px from the globe's centre) of each point for the camera, or null when it is behind the rim */
function project(pts: Vector3[], cam: { lat: number; lon: number; dist: number }, H: number): ([number, number] | null)[] {
  const axis = latLonToVec3(cam.lat, cam.lon);
  const e = new Vector3(0, 1, 0).cross(axis).normalize();
  const n = axis.clone().cross(e).normalize();
  return pts.map((p) => {
    const z = p.dot(axis);
    if (z < 1 / cam.dist) return null;
    return [p.dot(e) / (cam.dist - z) / PER_PX(H), p.dot(n) / (cam.dist - z) / PER_PX(H)];
  });
}
const stop = (lat: number, lon: number) => ({ lat, lon });
const LONDON = stop(51.5, -0.1), PARIS = stop(48.9, 2.3), ROME = stop(41.9, 12.5), ATHENS = stop(38, 23.7), CAIRO = stop(30, 31.2);
const TEHRAN = stop(35.7, 51.4), DELHI = stop(28.6, 77.2), XIAN = stop(34.3, 108.9);
/** stops and the bowed lines between them, as the trails draw them (bow −1 and +1: both sides) */
function route(stops: { lat: number; lon: number }[]): { stops: Vector3[]; arcs: Vector3[] } {
  const arcs: Vector3[] = [];
  for (let k = 0; k + 1 < stops.length; k++) for (const bow of [-1, 1]) arcs.push(...arcPoints(stops[k].lat, stops[k].lon, stops[k + 1].lat, stops[k + 1].lon, 40, 1.004, bow));
  return { stops: stops.map((s) => latLonToVec3(s.lat, s.lon)), arcs };
}

describe('tablet playback (1024×768): the bowed lines stay inside the free space', () => {
  // the free rectangle between the sentence and the timeline
  const frame: StageFrame = { sx: 0, sy: 0, r: 250, hw: 476, hh: 250, open: true };
  const H = 768;
  it('every sampled point of every line is inside the free rectangle', () => {
    const { stops, arcs } = route([LONDON, PARIS, ROME, ATHENS, CAIRO]);
    const all = [...stops, ...arcs];
    const cam = fitRegion(all, frame, H, all.map((_, i) => (i < stops.length ? 1 : 0)));
    expect(cam.whole).toBe(false);
    for (const q of project(all, cam, H)) {
      expect(q).not.toBeNull();
      expect(Math.abs(q![0])).toBeLessThanOrEqual(frame.hw);
      expect(Math.abs(q![1])).toBeLessThanOrEqual(frame.hh);
    }
  });
  it('the lines pull the camera back at least as far as the stops alone', () => {
    const { stops, arcs } = route([LONDON, ATHENS, CAIRO]);
    expect(fitRegion([...stops, ...arcs], frame, H).dist).toBeGreaterThanOrEqual(fitRegion(stops, frame, H).dist - 1e-9);
  });
});

describe('phone results and playback (390×844): the whole globe is sized from the routes, not the screen width', () => {
  const H = 844;
  const frame: StageFrame = { sx: 0, sy: 0, r: 181, hw: 181, hh: 300, open: true };
  const { stops, arcs } = route([LONDON, ROME, TEHRAN, DELHI, XIAN]);
  const all = [...stops, ...arcs];
  const centre = stops.reduce((s, p) => s.add(p), new Vector3()).normalize();
  it('a Europe-to-Asia sentence gets a bigger globe than the width-sized one', () => {
    const cam = fitWhole(centre, all, frame, H);
    expect(cam.dist).toBeLessThan(discDistance(frame.r, H) - 0.2);
    // never bigger than the allowed overflow or the free height
    expect(cam.dist).toBeGreaterThanOrEqual(discDistance(Math.min(frame.hh, frame.hw * OPEN_OVERFLOW), H) - 1e-9);
  });
  it('every stop and line point on the near side is still inside the free rectangle', () => {
    const cam = fitWhole(centre, all, frame, H);
    for (const q of project(all, cam, H)) {
      if (!q) continue;
      expect(Math.abs(q[0])).toBeLessThanOrEqual(frame.hw);
      expect(Math.abs(q[1])).toBeLessThanOrEqual(frame.hh);
    }
  });
  it('a route across the Atlantic (England to Mexico) is put in the middle, so the globe grows there too', () => {
    const r = route([LONDON, stop(40.4, -3.7), stop(19.4, -99.1)]);
    const pts = [...r.stops, ...r.arcs];
    // the playback camera's own centre leans towards the moving word: here, well west of the route's middle
    const cam = fitWhole(latLonToVec3(20, -75), pts, frame, H);
    expect(cam.dist).toBeLessThan(discDistance(frame.r, H) * 0.9);
    for (const q of project(pts, cam, H)) {
      expect(q).not.toBeNull();
      expect(Math.abs(q![0])).toBeLessThanOrEqual(frame.hw);
    }
  });
  it('beside a panel (free space not open to both window sides) the whole disc still fits', () => {
    const cam = fitWhole(centre, all, { ...frame, open: false }, H);
    expect(cam.dist).toBeGreaterThanOrEqual(discDistance(frame.r, H) - 1e-9);
  });
});

describe('the "drag to turn the globe" hint', () => {
  const word = (lat: number, lon: number, isFunction = false) => ({ isFunction, hops: [{ ...LONDON }, { lat, lon }] }) as unknown as ResolvedWord;
  const axis = latLonToVec3(30, 20);
  it('is off when every content word ends on the near side', () => {
    expect(hiddenEnds([word(ROME.lat, ROME.lon), word(DELHI.lat, DELHI.lon)], axis, 4)).toBe(false);
  });
  it('is on when a content word ends on the far side (Mexico seen from over the Mediterranean)', () => {
    expect(hiddenEnds([word(ROME.lat, ROME.lon), word(19.4, -99.1)], axis, 4)).toBe(true);
  });
  it('ignores grammar words and words without a journey', () => {
    expect(hiddenEnds([word(19.4, -99.1, true), { isFunction: false, hops: [{ ...LONDON }] } as unknown as ResolvedWord], axis, 4)).toBe(false);
  });
});
