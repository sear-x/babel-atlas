import type { FamilyKey, ResolvedWord } from '../data/types';

/**
 * The one source of truth for language-family names and colours: the word card, the atlas legend and
 * stats, the streams on the globe and the posters all read from here.
 *
 * Colours: the first 22 were chosen so that every pair is far apart in OKLab, a perceptual colour
 * space (smallest gap 0.11, Germanic/Greek). The rest are spread the same way (smallest gap 0.08).
 * Grey is kept for "unknown origin" only.
 */
const TABLE: Record<string, [label: string, color: string]> = {
  germanic: ['Germanic', '#69b7ff'],
  italic: ['Latin & Romance', '#ffa94d'],
  hellenic: ['Greek', '#c3a6ff'],
  celtic: ['Celtic', '#3fd6a4'],
  semitic: ['Semitic', '#ff7eb6'],
  indoiranian: ['Indo-Iranian', '#f4e35f'],
  sinotibetan: ['Sino-Tibetan', '#ff6a4d'],
  'balto-slavic': ['Balto-Slavic', '#74940e'],
  uralic: ['Uralic', '#b552d9'],
  turkic: ['Turkic', '#3495a2'],
  austronesian: ['Austronesian', '#a9eafc'],
  'uto-aztecan': ['Uto-Aztecan', '#567bf7'],
  japonic: ['Japonic', '#b26f88'],
  'niger-congo': ['Niger-Congo', '#fabecc'],
  dravidian: ['Dravidian', '#adbd14'],
  'pama-nyungan': ['Pama-Nyungan (Aboriginal Australian)', '#73fa76'],
  mayan: ['Mayan', '#b97515'],
  quechuan: ['Quechuan', '#e6396e'],
  'tai-kadai': ['Tai-Kadai', '#b7a372'],
  austroasiatic: ['Austroasiatic', '#2bbe38'],
  algonquian: ['Algonquian', '#bdd4a3'],
  arawakan: ['Arawakan', '#9293c3'],
  tupian: ['Tupian', '#e377fb'],
  afroasiatic: ['Afroasiatic (Berber, Chadic)', '#4efeda'],
  armenian: ['Armenian', '#6fb3ad'],
  iroquoian: ['Iroquoian', '#38dbf0'],
  siouan: ['Siouan', '#d89fac'],
  egyptian: ['Egyptian', '#a37ef4'],
  mongolic: ['Mongolic', '#069ce4'],
  koreanic: ['Koreanic', '#35aa76'],
  'na-dene': ['Na-Dene', '#e051ba'],
  muskogean: ['Muskogean', '#ffa6fc'],
  'eskimo-aleut': ['Eskimo-Aleut', '#ca80c7'],
  tungusic: ['Tungusic', '#df500c'],
  albanian: ['Albanian', '#fcd7ab'],
  anatolian: ['Anatolian (Hittite, Luwian)', '#aac6f2'],
  basque: ['Basque (isolate)', '#7ada3d'],
  'nilo-saharan': ['Nilo-Saharan', '#8d915f'],
  khoe: ['Khoe', '#e18528'],
  tocharian: ['Tocharian', '#b7f29a'],
  'hurro-urartian': ['Hurro-Urartian', '#e36c87'],
  aymaran: ['Aymaran', '#e1c33c'],
  'mixe-zoque': ['Mixe-Zoque', '#cdf118'],
  salishan: ['Salishan', '#9973b9'],
  caddoan: ['Caddoan', '#d2a408'],
  isolate: ['Language isolate', '#85bc79'],
  imitative: ['Imitative (copies a sound)', '#d8c3a5'],
  unknown: ['Unknown origin', '#8a8578'],
};

/** Language code -> family, for languages the data files lump together ("americas", "african", "other"…). */
const BY_LANG: Record<string, string> = {};
const group = (fam: string, codes: string) => codes.split(' ').forEach((c) => (BY_LANG[c] = fam));
group('uto-aztecan', 'azc-nah-pro nci nah ood ute');
group('kiowa-tanoan', 'tew');
group('mayan', 'yua mop');
group('quechuan', 'qu');
group('aymaran', 'ay');
group('tupian', 'tpw gn');
group('arawakan', 'tnq awd-pro');
group('algonquian', 'alg-pro oj alq nrr wam mia cr unm umu pot mez otw pim xpq mic');
group('iroquoian', 'wya moh see chr lsw');
group('siouan', 'dak lkt sio-pro iow oma ksk');
group('na-dene', 'nv gwi apk');
group('muskogean', 'cho akz mus');
group('caddoan', 'cad');
group('eskimo-aleut', 'ale esx-esk-pro iu');
group('mixe-zoque', 'mze-pro');
group('salishan', 'lut');
group('yuman', 'dih');
group('chumashan', 'veo');
group('araucanian', 'arn');
group('isolate', 'zun was ain sux');
group('niger-congo', 'wo sw zu xh ee fon lg yo kg kmb bnt-pro ig sn rw bm ny tn snk ff its');
group('nilo-saharan', 'luo');
group('khoe', 'naq');
group('pama-nyungan', 'xdk kky adt xul kld');
group('hurro-urartian', 'xur qhu-pro');
group('tai-kadai', 'tai-pro th lo');
group('austroasiatic', 'vi unr');
group('koreanic', 'ko okm');
group('phrygian', 'xpg');
group('meroitic', 'xmr');
group('iberian', 'xib');
group('basque', 'eu euq-pro');
group('tyrsenian (etruscan)', 'ett');
/** data-file families that are only umbrella buckets: a language not listed above falls back to these */
const UMBRELLA: Record<string, string> = { americas: 'indigenous american', african: 'african', australian: 'pama-nyungan', english: 'germanic' };

/** The family a hop's language belongs to, for display. */
export function familyOfLang(code: string, dataFamily: string): FamilyKey {
  return BY_LANG[code] ?? UMBRELLA[dataFamily] ?? dataFamily;
}

function titleCase(s: string): string {
  return s.replace(/(^|[\s-])(\p{L})/gu, (_, p, c) => p + c.toUpperCase());
}

/** Stable colour for a family missing from the table (a rare one): a mid-bright hue from its name. */
function hashColor(key: string): string {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return oklchHex(0.78, 0.12, h % 360);
}

// ---------- colour distance and the per-sentence palette (review round 4, item 3) ----------

const toLin = (u: number) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const toSrgb = (u: number) => (u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055);

/** A #rrggbb colour in OKLab (a perceptual colour space): [lightness, green–red, blue–yellow]. */
export function oklab(hex: string): [number, number, number] {
  const c = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * c[0] + 0.5363325363 * c[1] + 0.0514459929 * c[2]);
  const m = Math.cbrt(0.2119034982 * c[0] + 0.6806995451 * c[1] + 0.1073969566 * c[2]);
  const s = Math.cbrt(0.0883024619 * c[0] + 0.2817188376 * c[1] + 0.6299787005 * c[2]);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** OKLCh (lightness, chroma, hue in degrees) to #rrggbb, lowering chroma until it fits in sRGB. */
function oklchHex(L: number, C: number, hDeg: number): string {
  const h = (hDeg * Math.PI) / 180;
  for (let c = C; c >= 0; c -= 0.005) {
    const a = c * Math.cos(h), b = c * Math.sin(h);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (rgb.every((v) => v >= -1e-4 && v <= 1.0001)) return '#' + rgb.map((v) => Math.round(Math.min(1, Math.max(0, toSrgb(v))) * 255).toString(16).padStart(2, '0')).join('');
  }
  return '#c0c0c0';
}

/**
 * How different two inks look as thin lines and small text on the dark ground. Plain OKLab distance
 * counts a lightness step as much as a hue step, so a pale blue and a deeper blue (Germanic #69b7ff and
 * Uto-Aztecan #567bf7, 0.16 apart) score as "far apart" yet both read as "blue". Lightness is weighted at
 * half here, so differences have to come mostly from hue and colourfulness.
 */
export function inkDistance(x: string, y: string): number {
  const a = oklab(x), b = oklab(y);
  return Math.hypot((a[0] - b[0]) * 0.5, a[1] - b[1], a[2] - b[2]);
}

/** The smallest ink distance allowed between two families shown in the same sentence. */
export const INK_MIN = 0.12;

// ---------- colour-blind views (Phase 2 item 11) ----------
// Machado et al. (2009) full-severity matrices, in linear RGB: protan (no red cones), deutan (no green
// cones, the commonest), tritan (no blue cones).
const CVD: Record<'protan' | 'deutan' | 'tritan', number[][]> = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
export const CVD_KINDS = Object.keys(CVD) as (keyof typeof CVD)[];

/** How a #rrggbb ink looks to someone with that colour-vision deficiency (as #rrggbb). */
export function simulateCvd(hex: string, kind: keyof typeof CVD): string {
  const c = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return '#' + CVD[kind].map((row) => Math.round(Math.min(1, Math.max(0, toSrgb(Math.min(1, Math.max(0, row[0] * c[0] + row[1] * c[1] + row[2] * c[2]))))) * 255).toString(16).padStart(2, '0')).join('');
}

/** The smallest ink distance between two inks in any of the three colour-blind views. */
export function cvdDistance(x: string, y: string): number {
  return Math.min(...CVD_KINDS.map((k) => inkDistance(simulateCvd(x, k), simulateCvd(y, k))));
}

/** In colour-blind views hues collapse onto one axis, so the bar is lower; lightness still separates them. */
export const CVD_MIN = 0.06;

/**
 * How well two inks stand apart, as one number: normal vision counts a thousand times as much as the colour-blind
 * views, so it is always met first. Each part is capped at its bar: 1001 = both bars met. Cached: the
 * palette search asks often.
 */
const ratioCache = new Map<string, number>();
const SEP_OK = 1001;
function inkRatio(x: string, y: string): number {
  const k = x < y ? x + y : y + x;
  let r = ratioCache.get(k);
  if (r === undefined) { r = 1000 * Math.min(1, inkDistance(x, y) / INK_MIN) + Math.min(1, cvdDistance(x, y) / CVD_MIN); ratioCache.set(k, r); }
  return r;
}

/** Spare inks for reassigning a clashing family: 24 hues at even steps, mid-bright, as colourful as sRGB allows. */
// plus lighter and deeper rows: in colour-blind views many hues look alike, and lightness keeps them apart
const RESERVE = [
  ...Array.from({ length: 24 }, (_, i) => oklchHex(0.78, 0.14, i * 15 + 7)),
  ...Array.from({ length: 24 }, (_, i) => oklchHex(0.9, 0.1, i * 15)),
  ...Array.from({ length: 24 }, (_, i) => oklchHex(0.68, 0.16, i * 15 + 4)),
  ...Array.from({ length: 12 }, (_, i) => oklchHex(0.84, 0.05, i * 30 + 10)),
];

/**
 * Colours for the families of one sentence. The most common family first keeps its own colour; each next
 * one keeps its own too unless it is closer than INK_MIN to one already given, in which case it takes the
 * spare ink (from the families not in this sentence, then the reserve) furthest from all those given.
 * "Unknown origin" always stays grey. Deterministic: the same sentence always gets the same colours.
 */
/** ties go to the family listed first in the table (roughly the most common in English) */
const rank = (f: FamilyKey) => { const i = KNOWN_FAMILIES.indexOf(f); return i < 0 ? 999 : i; };

export function paletteFor(families: FamilyKey[]): Map<FamilyKey, string> {
  const count = new Map<FamilyKey, number>();
  for (const f of families) count.set(f, (count.get(f) ?? 0) + 1);
  const order = [...count.keys()].sort((a, b) => (a === 'unknown' ? -1 : b === 'unknown' ? 1 : 0) || count.get(b)! - count.get(a)! || rank(a) - rank(b));
  const out = new Map<FamilyKey, string>();
  const spares = [...KNOWN_FAMILIES.filter((f) => !count.has(f) && f !== 'unknown').map((f) => TABLE[f][1]), ...RESERVE];
  // how well an ink stands apart from those already given: in normal vision and in colour-blind views,
  // each measured against its own bar (1 = just enough)
  const gap = (c: string) => Math.min(Infinity, ...[...out.values()].map((u) => inkRatio(c, u)));
  for (const f of order) {
    const own = TABLE[f]?.[1] ?? hashColor(f);
    if (f === 'unknown' || gap(own) >= SEP_OK - 1e-9) {
      out.set(f, own);
      continue;
    }
    let best = own, bestGap = gap(own);
    for (const c of spares) {
      const g = gap(c);
      if (g > bestGap + 1e-9) { best = c; bestGap = g; }
    }
    out.set(f, best);
  }
  // repair (local search): while any two inks are still too close, move one family (never the commonest,
  // never grey "unknown") to the spare ink that leaves the whole sentence furthest apart
  // how far the sentence is from "every pair far enough apart": the sum of each pair's shortfall (0 = done)
  const deficit = (m: Map<FamilyKey, string>) => { const v = [...m.values()]; let d = 0; for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) d += SEP_OK - inkRatio(v[i], v[j]); return d; };
  let score = deficit(out);
  for (let round = 0; round < 24 && score > 1e-9; round++) {
    const used = new Set(out.values());
    let bestMap: Map<FamilyKey, string> | null = null;
    for (const pick of out.keys()) {
      if (pick === order[0] || pick === 'unknown') continue;
      for (const c of spares) {
        if (used.has(c)) continue;
        const m = new Map(out).set(pick, c);
        const sc = deficit(m);
        if (sc < score - 1e-9) { score = sc; bestMap = m; }
      }
    }
    if (!bestMap) break;
    for (const [k, v] of bestMap) out.set(k, v);
  }
  return out;
}

/**
 * Each word's own ink (review round 4, item 4b): its family's colour, stepped slightly lighter or darker
 * and a few degrees round the colour wheel per word, so that in a sentence of one family the individual
 * paths can still be told apart. Function words (the, and…) keep the plain family colour.
 */
export function wordInks(words: ResolvedWord[]): string[] {
  const groups = new Map<FamilyKey, number[]>();
  words.forEach((w, i) => {
    if (w.status !== 'ok' || w.isFunction || w.hops.length < 2) return;
    const f = wordFamily(w);
    groups.set(f, [...(groups.get(f) ?? []), i]);
  });
  const out = words.map((w) => familyColor(wordFamily(w)));
  for (const [f, idx] of groups) {
    if (idx.length < 2) continue;
    const [L, a, b] = oklab(familyColor(f));
    const C = Math.hypot(a, b);
    const h = (Math.atan2(b, a) * 180) / Math.PI;
    const amp = Math.min(1, (idx.length - 1) / 4);
    idx.forEach((wi, k) => {
      // alternate lighter/darker so neighbours in the sentence differ most
      const t = (k / (idx.length - 1) - 0.5) * 2; // -1 … 1
      const s = (k % 2 ? 1 : -1) * Math.abs(t);
      out[wi] = oklchHex(Math.min(0.9, Math.max(0.6, L + s * 0.09 * amp)), C, h + t * 14 * amp);
    });
  }
  return out;
}

let sentencePalette = new Map<FamilyKey, string>();

/** Fixes the colours for the sentence about to be shown (the flight, atlas, word cards and posters all read them). */
export function setSentenceFamilies(words: ResolvedWord[]): void {
  sentencePalette = paletteFor(words.filter((w) => w.status !== 'missing').map(wordFamily));
}

export function familyLabel(f: FamilyKey): string {
  return TABLE[f]?.[0] ?? titleCase(f);
}

export function familyColor(f: FamilyKey): string {
  return sentencePalette.get(f) ?? TABLE[f]?.[1] ?? hashColor(f);
}

/** Every family with a fixed colour (for tests and the poster legend). */
export const KNOWN_FAMILIES = Object.keys(TABLE);

/** The family of a whole word, as shown in the legend and stats ('unknown' / 'imitative' when it has none). */
export function wordFamily(w: ResolvedWord): FamilyKey {
  if (w.status === 'imitative') return 'imitative';
  // a stated origin "formed in English" (abbreviation, clipping, compound) counts as an English coinage
  if (w.status === 'note' && w.familyDetail === 'english') return w.family;
  if (w.status !== 'ok') return 'unknown';
  return w.family;
}

/** Word-card heading: the family name (same as the legend), plus how the word came. */
export function originLabel(w: ResolvedWord): string {
  const f = familyLabel(wordFamily(w));
  if (w.familyDetail === 'english') return `${f} · coined in English`;
  if (w.status !== 'ok') return f;
  if (w.family === 'italic' && w.viaFrench) return `${f} · via French`;
  return f;
}

export interface Stat {
  key: FamilyKey;
  label: string;
  pct: number;
  family: FamilyKey;
}

/** Rounds shares to whole percentages that add up to exactly 100 (largest remainder method). */
export function roundShares(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const out = exact.map(Math.floor);
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  const order = exact.map((e, i) => [e - out[i], i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of order) if (rest-- > 0) out[i]++;
  return out;
}

/**
 * Shares shown for display (Phase 3 visual item 6; planner's review B9): always whole percentages that add up
 * to exactly 100, in one style everywhere. Equal counts show equal numbers: values with the same count are
 * rounded up or down together (whichever leaves less to settle), and what is left (a point or two) goes to the
 * largest share, as printed tables do (8 · 4 · 1 · 1 · 1 words: 52 · 27 · 7 · 7 · 7). Only when every count is
 * equal and cannot be (3 words, three families) does one share take the extra point (34 · 33 · 33).
 */
export function displayShares(values: number[]): number[] {
  const total = values.reduce((a, b) => a + b, 0);
  if (!total) return values.map(() => 0);
  const exact = values.map((v) => (v / total) * 100);
  const out = exact.map(Math.floor);
  // groups of equal counts, the largest remainder first
  const groups = new Map<string, number[]>();
  values.forEach((v, i) => { const k = v.toFixed(9); groups.set(k, [...(groups.get(k) ?? []), i]); });
  const order = [...groups.values()].sort((a, b) => exact[b[0]] - out[b[0]] - (exact[a[0]] - out[a[0]]));
  let rest = 100 - out.reduce((a, b) => a + b, 0);
  for (const g of order) {
    if (rest <= 0 || exact[g[0]] - out[g[0]] < 1e-9) break;
    // a whole group goes up only when that overshoots by less than leaving it down falls short
    if (g.length <= rest || g.length - rest < rest) { for (const i of g) out[i]++; rest -= g.length; }
  }
  if (rest !== 0) {
    const big = values.indexOf(Math.max(...values));
    out[big] += rest;
  }
  return out;
}

/**
 * Share of the sentence's words by family, e.g. 64% Germanic · 27% Latin & Romance · 9% Semitic.
 * Words that are not in the data at all ("asdf") are left out and counted separately; words whose
 * origin is unknown to scholars count as "Unknown origin". Every family listed adds up to 100.
 */
export function originStats(words: ResolvedWord[]): { stats: Stat[]; notInData: number } {
  const counts = new Map<FamilyKey, number>();
  let notInData = 0;
  for (const w of words) {
    // personal names and abbreviations have no origin of their own here: left out (Phase 3 item 8)
    if (w.nameLike) continue;
    if (w.status === 'missing') { notInData++; continue; }
    const f = wordFamily(w);
    // a compound's parts split the word between their families (Phase 3 item 7)
    counts.set(f, (counts.get(f) ?? 0) + (w.weight ?? 1));
  }
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1] || familyLabel(a[0]).localeCompare(familyLabel(b[0])));
  const pct = displayShares(rows.map((r) => r[1]));
  return { stats: rows.map(([f], i) => ({ key: f, label: familyLabel(f), pct: pct[i], family: f })), notInData };
}

// ---------- Phase 2 item 18: family colours used as text ----------
const PAGE_INK = [5, 6, 10];
function relLum(rgb: number[]): number {
  const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}
function hexRgb(hex: string): number[] {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** WCAG contrast of `hex`, drawn at `alpha` over the page ink, against the page ink. */
export function inkContrast(hex: string, alpha = 1): number {
  const c = hexRgb(hex).map((v, i) => v * alpha + PAGE_INK[i] * (1 - alpha));
  const a = relLum(c);
  const b = relLum(PAGE_INK);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
/** The lowest opacity a word in the sentence is ever shown at (dimmed while another word is open). */
export const TEXT_DIM = 0.74;
const textCache = new Map<string, string>();
/**
 * The same hue, lightened only as far as needed so that text in it reads at 4.5:1 or better on the page
 * ink even when dimmed to TEXT_DIM (WCAG AA). Paths on the map keep the family's own ink.
 */
export function textInk(hex: string): string {
  let out = textCache.get(hex);
  if (out) return out;
  out = hex;
  if (/^#[0-9a-f]{6}$/i.test(hex) && inkContrast(hex, TEXT_DIM) < 4.6) {
    const [L, a, b] = oklab(hex);
    const C = Math.hypot(a, b);
    const h = (Math.atan2(b, a) * 180) / Math.PI;
    for (let l = L; l <= 1.001; l += 0.01) {
      out = oklchHex(Math.min(1, l), C * Math.max(0.4, 1 - (l - L) * 1.5), h);
      if (inkContrast(out, TEXT_DIM) >= 4.6) break;
    }
  }
  textCache.set(hex, out);
  return out;
}
