// Review round 3, item G: paths as pen strokes in gold ink. The stroke is widest and brightest right
// behind the nib (wet ink), with a slight swell and thinning along its length like a pen's pressure, and
// settles into a fine line: solid for inherited steps, dashed for borrowed ones, fainter for uncertain ones.
// Edges are anti-aliased in screen pixels, so even the fine line stays crisp instead of glowing.
export const trailVert = /* glsl */ `
attribute vec3 aPrev;
attribute vec3 aNext;
attribute float aSide;
attribute float aU;      // position along the chain in hop units (segment index + t)
attribute float aS;      // arc length along the chain (world units), for dashes and pen pressure
attribute float aAge;    // 0 = present day … 1 = deepest time (timeline progress)
attribute float aDash;   // +1 on borrowed segments, +2 on uncertain / modelled-on ones, +4 on "ultimately" jumps
uniform vec2 uRes;
uniform float uWidth;    // pixels, at full pressure
uniform float uHead;     // head position in hop units
uniform float uTail;     // wet-ink length in hop units
uniform float uDone;     // 1 when the chain is complete (atlas)
uniform float uSeed;
varying float vU;
varying float vS;
varying float vAge;
varying float vDash;
varying float vBehind;
varying float vEdge;
varying float vHalfPx;
varying float vCover;
varying float vFacing;

vec2 toScreen(vec4 c, vec2 aspect) { return c.xy / c.w * aspect; }

void main() {
  vec3 P = position;
  vec4 mvP = modelViewMatrix * vec4(P, 1.0);
  vec4 cP = projectionMatrix * mvP;
  vec4 cN = projectionMatrix * modelViewMatrix * vec4(aNext, 1.0);
  vec4 cR = projectionMatrix * modelViewMatrix * vec4(aPrev, 1.0);
  vec2 aspect = vec2(uRes.x / uRes.y, 1.0);
  vec2 sN = toScreen(cN, aspect);
  vec2 sR = toScreen(cR, aspect);
  vec2 dir = sN - sR;
  dir = length(dir) < 1e-6 ? vec2(1.0, 0.0) : normalize(dir);
  vec2 nrm = vec2(-dir.y, dir.x);
  nrm.x /= aspect.x;

  float behind = uHead - aU;           // how far behind the nib this vertex is (hop units)
  vBehind = behind;
  float wet = clamp(1.0 - behind / max(uTail, 1e-3), 0.0, 1.0);
  // pen pressure: a slow swell and thinning along the stroke (different for every word)
  float pressure = 0.82 + 0.18 * sin(aS * 31.0 + uSeed * 6.28) * sin(aS * 9.0 + uSeed * 3.1);
  float taper = behind < 0.0 ? 0.0 : mix(0.46, 1.0, pow(wet, 2.0)) * pressure;
  taper = mix(taper, 0.62 * pressure, uDone);
  float wPx = uWidth * taper;                 // intended full width in pixels
  float drawPx = max(wPx, 1.2) + 1.0;         // drawn a pixel wider for the anti-aliased edge
  vHalfPx = drawPx * 0.5;
  vCover = min(1.0, wPx / 1.2);               // lines thinner than ~1 px are drawn fainter instead
  cP.xy += nrm * aSide * (drawPx * 0.5) / uRes.y * 2.0 * cP.w;
  gl_Position = cP;

  vec3 wp = (modelMatrix * vec4(P, 1.0)).xyz;
  vFacing = dot(normalize(position), normalize(cameraPosition - wp));
  vU = aU;
  vS = aS;
  vAge = aAge;
  vDash = aDash;
  vEdge = aSide;
}`;

export const trailFrag = /* glsl */ `
uniform vec3 uNow;
uniform vec3 uDeep;
uniform vec3 uFamily;
uniform float uTail;
uniform float uAtlas;     // 0 during migration, 1 in the atlas (family colours)
uniform float uOpacity;
uniform float uResidue;   // strength of the line left behind
uniform float uHighlight; // 1 = selected word, -1 = dimmed, 0 = normal
uniform float uTime;
varying float vU;
varying float vS;
varying float vAge;
varying float vDash;
varying float vBehind;
varying float vEdge;
varying float vHalfPx;
varying float vCover;
varying float vFacing;
void main() {
  if (vBehind < 0.0) discard;
  float wet = clamp(1.0 - vBehind / max(uTail, 1e-3), 0.0, 1.0);
  // crisp edge: one pixel of anti-aliasing, whatever the width
  float px = (1.0 - abs(vEdge)) * vHalfPx;
  float edge = clamp(px - 0.5, 0.0, 1.0) * vCover;
  float residue = uResidue * (1.0 + 0.6 * uHighlight);
  float fresh = pow(wet, 1.6);
  float intensity = max(fresh, residue);
  // borrowed steps: a clean dashed line once the ink has settled
  float isBor = mod(vDash, 2.0);
  float unsure = step(1.5, mod(vDash, 4.0));
  float isUlt = step(3.5, vDash);
  // uncertain steps are dashed too (faint dashes, as About and the legend say: Phase 3 item 9)
  float dash = mix(1.0, step(0.38, fract(vS * 30.0)), max(isBor, unsure));
  float settled = 1.0 - smoothstep(0.15, 0.45, fresh);
  intensity *= mix(1.0, dash, settled);
  // uncertain steps ("possibly from ..."): a fainter line
  intensity *= mix(1.0, 0.42, unsure * settled);
  // "ultimately" jumps (steps skipped by the entry): an elided, dotted line
  float dots = step(0.72, fract(vS * 70.0));
  intensity *= mix(1.0, dots * 0.7, isUlt * settled);
  // ink: pale fresh gold near the present, deeper gold further back in time; family inks in the atlas
  vec3 ink = mix(uNow, uDeep, smoothstep(0.0, 0.7, vAge));
  vec3 col = mix(ink, uFamily, uAtlas * 0.85);
  // the wet ink right behind the nib is brighter
  col *= 1.0 + 0.6 * pow(wet, 8.0);
  float face = smoothstep(-0.25, 0.15, vFacing);
  float a = intensity * edge * uOpacity * face;
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}`;

export const headVert = /* glsl */ `
attribute float aSize;
attribute float aBright;
attribute vec3 aColor;
uniform float uPixelRatio;
varying float vBright;
varying vec3 vColor;
varying float vFacing;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vFacing = dot(normalize(position), normalize(cameraPosition - wp.xyz));
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uPixelRatio * (3.0 / -mv.z);
  vBright = aBright;
  vColor = aColor;
}`;

export const headFrag = /* glsl */ `
varying float vBright;
varying vec3 vColor;
varying float vFacing;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  // the nib: a small crisp point of light with only a whisper of halo (no glow ball)
  float core = 1.0 - smoothstep(0.3, 0.46, d);
  float halo = exp(-d * d * 16.0) * 0.12;
  float face = smoothstep(-0.2, 0.2, vFacing);
  float a = (core * 0.95 + halo) * vBright * face;
  vec3 col = mix(vColor, vec3(1.0, 0.96, 0.86), (1.0 - smoothstep(0.0, 0.25, d)) * 0.5);
  gl_FragColor = vec4(col * a, a);
  #include <colorspace_fragment>
}`;
