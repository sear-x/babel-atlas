import { Vector3 } from 'three';

const D2R = Math.PI / 180;

/** lat/lon in degrees -> point on a sphere of radius r. lon 0 faces +z, north is +y. */
export function latLonToVec3(lat: number, lon: number, r = 1, out = new Vector3()): Vector3 {
  const la = lat * D2R;
  const lo = lon * D2R;
  return out.set(Math.cos(la) * Math.sin(lo) * r, Math.sin(la) * r, Math.cos(la) * Math.cos(lo) * r);
}

export function vec3ToLatLon(v: Vector3): { lat: number; lon: number } {
  const n = v.clone().normalize();
  return { lat: Math.asin(n.y) / D2R, lon: Math.atan2(n.x, n.z) / D2R };
}

/** Great-circle angle between two lat/lon points, in radians. */
export function angularDistance(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const a = latLonToVec3(aLat, aLon);
  const b = latLonToVec3(bLat, bLon);
  return Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
}

/**
 * Points along a great-circle arc lifted off the surface; height grows with distance.
 * Same-place hops (distance ~0) become a small vertical loop so they still read as a "hop".
 */
export function arcPoints(aLat: number, aLon: number, bLat: number, bLon: number, samples: number, radius = 1.002, bow = 0): Vector3[] {
  const a = latLonToVec3(aLat, aLon);
  const b = latLonToVec3(bLat, bLon);
  const ang = Math.acos(Math.min(1, Math.max(-1, a.dot(b))));
  // lower arcs: close-up regional views show short hops, and a tall loop over a 100 km hop looks odd
  const height = Math.min(0.08, 0.004 + ang * 0.07);
  // sideways bow (perpendicular to the path), up to ~20% of the hop length (review round 4: wider fan)
  const side = ang > 1e-4 && bow ? a.clone().cross(b).normalize().multiplyScalar(bow * Math.min(0.2 * ang, 0.07)) : null;
  const out: Vector3[] = [];
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    let p: Vector3;
    if (ang < 1e-4) p = a.clone();
    else {
      const s = Math.sin(ang);
      p = a.clone().multiplyScalar(Math.sin((1 - t) * ang) / s).add(b.clone().multiplyScalar(Math.sin(t * ang) / s));
    }
    const lift = Math.sin(Math.PI * t);
    if (side) p.normalize().addScaledVector(side, lift);
    p.normalize().multiplyScalar(radius + height * lift);
    out.push(p);
  }
  return out;
}

export function lerpAngle(a: number, b: number, t: number): number {
  let d = ((b - a + 540) % 360) - 180;
  return a + d * t;
}
