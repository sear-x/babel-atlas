// Builds public/data/coast.bin: "distance to the coast" fields for the engraved globe (review round 3, item G).
//
// Every cell stores how far it is from the nearest coastline, in degrees of arc: positive at sea, negative
// on land, clamped to ±D. The globe shader reads it to draw a sharp coastline (where the distance is 0),
// engraver's water-lines (lines at set distances out to sea) and the land tone, at any zoom, because a
// distance field stays smooth when magnified (unlike a picture of the coast).
//
// Two fields:
//   1. the whole world from Natural Earth 50 m (world-atlas land-50m), 1600×800 cells (0.225° each);
//   2. a sharper patch from Natural Earth 10 m (land-10m), 0.06° cells, 11°W–42°E and 33°N–63°N, used in
//      the close regional view (item A) where most everyday sentences stay.
// Each is computed on a raster twice as fine, then averaged down (sub-cell accuracy).
//
// File format (before compression): Uint16 field count, then per field: Uint16 cols, Uint16 rows,
// Float32 west longitude, Float32 north latitude, Float32 cell size (deg), Float32 D (deg), Float32 Q, then cols×rows
// bytes, row by row from the north, each byte = 128 + round(distance / D × Q) with Q = 36 levels a side (0.056° steps; 48 looked the same and cost 21 KB),
// stored as the difference from a prediction (left + up − up-left), which is exact on a smooth slope, so
// the file compresses well. The app's reader is src/gl/coast.ts. The whole file is deflate-compressed
// (raw deflate; the app unpacks it with the browser's DecompressionStream).
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { feature } from 'topojson-client';

const D = Number(process.env.COAST_D || 2); // degrees: distances beyond this are clamped (open ocean, deep inland)
/** byte curve: finer steps near the coast, coarser far out (where nothing needs precision) */
const GAMMA = Number(process.env.COAST_GAMMA || 1);
/** levels on each side of the coast (127 at most) */
const Q = Number(process.env.COAST_Q || 36);
const INF = 1e20;

function rings(file) {
  const topo = JSON.parse(readFileSync(`node_modules/world-atlas/${file}`, 'utf8'));
  const land = feature(topo, topo.objects.land);
  const out = [];
  for (const f of land.features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const p of polys) for (const r of p) out.push(r);
  }
  return out;
}

/**
 * Even-odd scanline fill of the land rings into a cols×rows grid (1 = land), cell centres sampled.
 * Each ring is filled on its own (toggling cells, so lakes inside land toggle back to water), with its
 * longitudes un-wrapped first: a few coastlines (Chukotka, Fiji…) cross the 180° meridian, and read
 * naively their edges would span the whole map and fill stripes right round the globe.
 */
function rasterize(rs, west, north, cell, cols, rows, wrap) {
  const grid = new Uint8Array(cols * rows);
  for (const ring0 of rs) {
    const ring = [];
    let shift = 0;
    for (let i = 0; i < ring0.length; i++) {
      if (i > 0) {
        const dx = ring0[i][0] - ring0[i - 1][0];
        if (dx > 180) shift -= 360;
        else if (dx < -180) shift += 360;
      }
      ring.push([ring0[i][0] + shift, ring0[i][1]]);
    }
    const byRow = new Map();
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [x1, y1] = ring[j];
      const [x2, y2] = ring[i];
      if (y1 === y2) continue;
      const lo = Math.min(y1, y2), hi = Math.max(y1, y2);
      const rFirst = Math.max(0, Math.ceil((north - hi) / cell - 0.5));
      const rLast = Math.min(rows - 1, Math.floor((north - lo) / cell - 0.5));
      for (let r = rFirst; r <= rLast; r++) {
        const lat = north - (r + 0.5) * cell;
        if (!(lat >= lo && lat < hi)) continue;
        let xs = byRow.get(r);
        if (!xs) byRow.set(r, (xs = []));
        xs.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    for (const [r, xs] of byRow) {
      xs.sort((a, b) => a - b);
      // a patch (no wrap) also takes the ring shifted a turn either way: un-wrapping can leave it 360° off
      for (const off of wrap ? [0] : [-360, 0, 360])
      for (let k = 0; k + 1 < xs.length; k += 2) {
        let c0 = Math.ceil((xs[k] + off - west) / cell - 0.5);
        let c1 = Math.floor((xs[k + 1] + off - west) / cell - 0.5);
        if (!wrap) {
          c0 = Math.max(0, c0);
          c1 = Math.min(cols - 1, c1);
        }
        for (let c = c0; c <= c1; c++) {
          const cc = wrap ? ((c % cols) + cols) % cols : c;
          grid[r * cols + cc] ^= 1;
        }
      }
    }
  }
  return grid;
}

/** 1-D squared distance transform (Felzenszwalb & Huttenlocher) of f, written into d. */
function dt1(f, n, d, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      if (s <= z[k] && k > 0) k--;
      else break;
    }
    if (s <= z[k]) { // k === 0 and the new parabola wins everywhere
      v[0] = q;
      z[1] = INF;
      continue;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

/**
 * Distance (degrees) from every cell to the nearest cell where grid === target. East–west steps are
 * shortened by cos(latitude) so distances are true distances on the globe (to within a few per cent
 * over the ±D range used). `wrap`: the grid spans all longitudes, so it wraps east–west.
 */
function distanceTo(grid, target, cols, rows, north, cell, wrap) {
  const pad = wrap ? cols : 0;
  const n = cols + 2 * pad;
  const f = new Float64Array(Math.max(n, rows));
  const d = new Float64Array(Math.max(n, rows));
  const v = new Int32Array(Math.max(n, rows));
  const z = new Float64Array(Math.max(n, rows) + 1);
  const g = new Float64Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const lat = north - (r + 0.5) * cell;
    const c2 = Math.max(0.02, Math.cos((lat * Math.PI) / 180)) ** 2;
    for (let i = 0; i < n; i++) {
      const c = (((i - pad) % cols) + cols) % cols;
      f[i] = grid[r * cols + c] === target ? 0 : INF;
    }
    dt1(f, n, d, v, z);
    for (let c = 0; c < cols; c++) g[r * cols + c] = Math.min(INF, d[c + pad] * c2);
  }
  const out = new Float32Array(cols * rows);
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) f[r] = g[r * cols + c];
    dt1(f, rows, d, v, z);
    for (let r = 0; r < rows; r++) out[r * cols + c] = Math.sqrt(d[r]) * cell;
  }
  return out;
}

/** The signed field on a 2× raster, averaged down to cols×rows and packed to bytes. */
function field(rs, west, north, cell, cols, rows, wrap) {
  const hc = cell / 2, HC = cols * 2, HR = rows * 2;
  const grid = rasterize(rs, west, north, hc, HC, HR, wrap);
  const toLand = distanceTo(grid, 1, HC, HR, north, hc, wrap);
  const toSea = distanceTo(grid, 0, HC, HR, north, hc, wrap);
  const bytes = new Uint8Array(cols * rows);
  let land = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let s = 0;
      for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
        const i = (r * 2 + dr) * HC + c * 2 + dc;
        // centre-to-centre distance minus half a cell = distance to the boundary between the cells
        s += grid[i] ? -(toSea[i] - hc / 2) : toLand[i] - hc / 2;
      }
      s /= 4;
      if (s < 0) land++;
      const t = Math.min(1, Math.abs(s) / D) ** GAMMA;
      bytes[r * cols + c] = 128 + Math.sign(s) * Math.round(t * Q);
    }
  }
  console.log(`  ${cols}×${rows} cells of ${cell}°, ${((land / (cols * rows)) * 100).toFixed(1)}% land`);
  return { cols, rows, west, north, cell, bytes };
}

/** Crop a field computed with a margin (so distances near the patch edge see land outside it). */
function crop(fd, west, north, cols, rows) {
  const c0 = Math.round((west - fd.west) / fd.cell);
  const r0 = Math.round((fd.north - north) / fd.cell);
  const bytes = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) bytes.set(fd.bytes.subarray((r0 + r) * fd.cols + c0, (r0 + r) * fd.cols + c0 + cols), r * cols);
  return { cols, rows, west: fd.west + c0 * fd.cell, north: fd.north - r0 * fd.cell, cell: fd.cell, bytes };
}

const t0 = Date.now();
console.log('world (land-50m):');
const WC = Number(process.env.COAST_W || 1600);
const world = field(rings('land-50m.json'), -180, 90, 360 / WC, WC, WC / 2, true);
console.log('Europe and the Mediterranean (land-10m):');
// Ireland to the Pontic steppe, Crete to central Norway: where the everyday Germanic/Romance/PIE paths run
const EU = { west: -11, north: 63, cell: 0.06, cols: Math.round(53 / 0.06), rows: Math.round(30 / 0.06) };
const M = 3; // margin in degrees
const euWide = field(rings('land-10m.json'), EU.west - M, EU.north + M, EU.cell, EU.cols + Math.round((2 * M) / EU.cell), EU.rows + Math.round((2 * M) / EU.cell), false);
const europe = crop(euWide, EU.west, EU.north, EU.cols, EU.rows);

const parts = [];
const n = Buffer.alloc(2);
n.writeUInt16LE(2, 0);
parts.push(n);
for (const fd of [world, europe]) {
  const h = Buffer.alloc(24);
  h.writeUInt16LE(fd.cols, 0);
  h.writeUInt16LE(fd.rows, 2);
  h.writeFloatLE(fd.west, 4);
  h.writeFloatLE(fd.north, 8);
  h.writeFloatLE(fd.cell, 12);
  h.writeFloatLE(D, 16);
  h.writeFloatLE(Q, 20);
  parts.push(h);
  // each byte is stored as its difference from a prediction: left + up - up-left (exact on a smooth slope)
  const delta = new Uint8Array(fd.bytes.length);
  const B = fd.bytes, W = fd.cols;
  for (let i = 0; i < B.length; i++) {
    const c = i % W;
    const a = c > 0 ? B[i - 1] : 0;
    const b = i >= W ? B[i - W] : 0;
    const ab = c > 0 && i >= W ? B[i - W - 1] : 0;
    const pred = Math.max(0, Math.min(255, a + b - ab));
    delta[i] = (B[i] - pred) & 255;
  }
  parts.push(Buffer.from(delta));
}
const raw = Buffer.concat(parts);
const packed = deflateRawSync(raw, { level: 9 });
writeFileSync('public/data/coast.bin', packed);
console.log(`coast.bin: ${(raw.length / 1024).toFixed(0)} KB raw → ${(packed.length / 1024).toFixed(0)} KB compressed (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
