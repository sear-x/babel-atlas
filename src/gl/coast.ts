import { loadBinary } from '../data/source';

/**
 * "Distance to the coast" fields (public/data/coast.bin, made by scripts/build-coast.mjs): for every cell,
 * how far it is from the nearest coastline in degrees of arc, positive at sea and negative on land, up to ±D.
 * The globe draws its coastlines, water-lines and land tone from these (as textures); the flat map and the
 * posters sample them directly with `CoastFields.at`.
 */
export interface CoastField {
  cols: number;
  rows: number;
  west: number;
  north: number;
  cell: number;
  /** distances are clamped to ±D degrees */
  D: number;
  /** byte b means distance (b − 128) / Q × D */
  Q: number;
  bytes: Uint8Array;
}

export class CoastFields {
  constructor(readonly world: CoastField, readonly detail: CoastField) {}

  /** Signed distance to the coast (degrees, + sea / − land) at a point, the sharper patch blended in where it exists. */
  at(lat: number, lon: number): number {
    const w = sample(this.world, lat, lon, true);
    const k = patchWeight(this.detail, lat, lon);
    return k > 0 ? w + (sample(this.detail, lat, lon, false) - w) * k : w;
  }
}

/** 1 well inside the patch, falling to 0 over its outer 1.5°. */
export function patchWeight(f: CoastField, lat: number, lon: number): number {
  const e = Math.min(lon - f.west, f.west + f.cols * f.cell - lon, f.north - lat, lat - (f.north - f.rows * f.cell));
  return Math.max(0, Math.min(1, e / 1.5));
}

function sample(f: CoastField, lat: number, lon: number, wrap: boolean): number {
  let x = (lon - f.west) / f.cell - 0.5;
  const y = Math.max(0, Math.min(f.rows - 1.001, (f.north - lat) / f.cell - 0.5));
  if (wrap) x = ((x % f.cols) + f.cols) % f.cols;
  else x = Math.max(0, Math.min(f.cols - 1.001, x));
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const x1 = wrap ? (x0 + 1) % f.cols : Math.min(f.cols - 1, x0 + 1);
  const y1 = Math.min(f.rows - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const b = f.bytes, W = f.cols;
  const v = (b[y0 * W + x0] * (1 - fx) + b[y0 * W + x1] * fx) * (1 - fy) + (b[y1 * W + x0] * (1 - fx) + b[y1 * W + x1] * fx) * fy;
  return ((v - 128) / f.Q) * f.D;
}

let cached: Promise<CoastFields> | null = null;

/** Loads and unpacks coast.bin once (raw deflate, then the build's prediction step undone). */
export function loadCoast(path = 'data/coast.bin'): Promise<CoastFields> {
  cached ??= (async () => {
    const packed = await loadBinary(path);
    const raw = new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const n = dv.getUint16(0, true);
    let o = 2;
    const fields: CoastField[] = [];
    for (let k = 0; k < n; k++) {
      const cols = dv.getUint16(o, true);
      const rows = dv.getUint16(o + 2, true);
      const f: CoastField = {
        cols,
        rows,
        west: dv.getFloat32(o + 4, true),
        north: dv.getFloat32(o + 8, true),
        cell: dv.getFloat32(o + 12, true),
        D: dv.getFloat32(o + 16, true),
        Q: dv.getFloat32(o + 20, true),
        bytes: new Uint8Array(cols * rows),
      };
      o += 24;
      const d = raw.subarray(o, o + cols * rows);
      o += cols * rows;
      const B = f.bytes;
      for (let i = 0; i < B.length; i++) {
        const c = i % cols;
        const a = c > 0 ? B[i - 1] : 0;
        const b = i >= cols ? B[i - cols] : 0;
        const ab = c > 0 && i >= cols ? B[i - cols - 1] : 0;
        const pred = Math.max(0, Math.min(255, a + b - ab));
        B[i] = (pred + d[i]) & 255;
      }
      fields.push(f);
    }
    return new CoastFields(fields[0], fields[1]);
  })();
  return cached;
}
