// GLSL for the globe. Kept as template strings so Vite bundles them without plugins.

// Review round 3, item G: the engraved night atlas. The sphere is drawn entirely in this shader from the
// coast distance fields (see src/gl/coast.ts): a fine ink coastline, engraver's water-lines following the
// coast out to sea (spaced wider and fainter with distance), a faint land tone, chart graticule lines and a
// thin ink line at the globe's edge. Widths are worked out in screen pixels, so lines stay about one pixel
// wide whether the whole globe or a close-up of Europe is on screen.
export const sphereVert = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vPosO;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vPosO = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const sphereFrag = /* glsl */ `
uniform vec3 uSea;
uniform vec3 uInk;
uniform vec3 uGold;
uniform float uPR;
uniform float uLand;
uniform float uDetail;
uniform sampler2D uWorld;
uniform vec4 uWorldBox;   // west, north, width (deg), height (deg)
uniform vec2 uWorldDQ;    // D, Q
uniform sampler2D uPatch;
uniform vec4 uPatchBox;
uniform vec2 uPatchDQ;
uniform vec4 uPulses[8];
varying vec3 vNormalW;
varying vec3 vPosW;
varying vec3 vPosO;

const float R2D = 57.29578;

float decode(float t, vec2 dq) { return (t * 255.0 - 128.0) / dq.y * dq.x; }

// a line of width w (px) at distance x (px) from its centre, anti-aliased over one pixel
float line(float x, float w) { return clamp(w * 0.5 + 0.5 - abs(x), 0.0, 1.0); }

void main() {
  vec3 n = normalize(vPosO);
  float lat = asin(clamp(n.y, -1.0, 1.0)) * R2D;
  float lon = atan(n.x, n.z) * R2D;
  // degrees of arc per screen pixel here
  float pxDeg = max(length(dFdx(n)), length(dFdy(n))) * R2D + 1e-6;

  // signed distance to the coast (deg): + sea, - land
  vec2 uvW = vec2((lon - uWorldBox.x) / uWorldBox.z, (uWorldBox.y - lat) / uWorldBox.w);
  float d = decode(texture2D(uWorld, uvW).r, uWorldDQ);
  if (uDetail > 0.0) {
    float e = min(min(lon - uPatchBox.x, uPatchBox.x + uPatchBox.z - lon), min(uPatchBox.y - lat, lat - (uPatchBox.y - uPatchBox.w)));
    float k = clamp(e / 1.5, 0.0, 1.0) * uDetail;
    if (k > 0.0) {
      vec2 uvP = vec2((lon - uPatchBox.x) / uPatchBox.z, (uPatchBox.y - lat) / uPatchBox.w);
      d = mix(d, decode(texture2D(uPatch, uvP).r, uPatchDQ), k);
    }
  }
  float dp = d / pxDeg; // distance to the coast in pixels

  vec3 V = normalize(cameraPosition - vPosW);
  float ndv = clamp(dot(vNormalW, V), 0.0, 1.0);
  float face = smoothstep(0.0, 0.18, ndv); // lines thin out right at the edge instead of crowding

  // all mixing is done in display (sRGB) space, like ink on paper: a 10% line looks like 10%
  vec3 sea = pow(uSea, vec3(1.0 / 2.2));
  vec3 bone = pow(uInk, vec3(1.0 / 2.2));
  vec3 gold = pow(uGold, vec3(1.0 / 2.2));

  // sea: near-black with a faint darkening towards the edge, so it still reads as a sphere
  // a soft light from the upper left of the screen (fixed to the camera, so the lit side
  // stays where the eye expects it), a gentle day-to-night falloff, a slightly lifted sea and limb darkening
  vec3 Lw = normalize(transpose(mat3(viewMatrix)) * normalize(vec3(-0.55, 0.5, 0.68)));
  float lam = dot(normalize(vNormalW), Lw);
  float day = smoothstep(-0.45, 0.85, lam);
  float limb = mix(0.55, 1.0, pow(ndv, 0.45));
  vec3 col = (sea * (0.62 + 0.7 * day) + vec3(0.010, 0.014, 0.024) * day) * limb;
  float ink = 0.0;

  // land: a faint tone, a touch lighter just inside the coast (like an engraver's shading)
  float land = 1.0 - smoothstep(-0.6, 0.6, dp);
  float shore = exp(min(0.0, d) / 0.3);
  col = mix(col, bone, land * (0.075 + 0.04 * shore) * (0.55 + 0.6 * day) * limb * uLand);

  // coastline
  ink = max(ink, line(dp, 1.0 * uPR) * mix(0.5, 0.68, uDetail) * uLand);

  // water-lines: out to sea, each gap wider and each line fainter than the one before
  if (dp > 0.0 && d < uWorldDQ.x * 0.97) {
    float far = 1.0 - smoothstep(uWorldDQ.x * 0.5, uWorldDQ.x * 0.95, d);
    float pos = 0.0;
    float gap = 4.5 * uPR;
    float wl = 0.0;
    for (int k = 0; k < 5; k++) {
      pos += gap;
      wl = max(wl, line(dp - pos, 0.7 * uPR) * mix(0.18, 0.26, uDetail) * pow(0.68, float(k)));
      gap *= 1.4;
    }
    ink = max(ink, wl * far * uLand);
  }

  // graticule: every 15 deg, with 5 deg lines added in close views; meridians fade towards the poles
  float latPx = abs(fract(lat / 15.0 + 0.5) - 0.5) * 15.0 / pxDeg;
  float lonPx = abs(fract(lon / 15.0 + 0.5) - 0.5) * 15.0 * cos(lat / R2D) / pxDeg;
  float polar = 1.0 - smoothstep(70.0, 84.0, abs(lat));
  float grat = max(line(latPx, 0.7 * uPR), line(lonPx, 0.7 * uPR) * polar);
  float latM = abs(fract(lat / 5.0 + 0.5) - 0.5) * 5.0 / pxDeg;
  float lonM = abs(fract(lon / 5.0 + 0.5) - 0.5) * 5.0 * cos(lat / R2D) / pxDeg;
  float minor = max(line(latM, 0.6 * uPR), line(lonM, 0.6 * uPR) * polar) * uDetail;
  ink = max(ink, max(grat * 0.11, minor * 0.045) * (1.0 - 0.4 * land));

  // arrivals: a brief gold stain under the point
  float p = 0.0;
  for (int i = 0; i < 8; i++) {
    float dd = distance(n, normalize(uPulses[i].xyz));
    p = max(p, uPulses[i].w * smoothstep(0.07, 0.0, dd));
  }
  col = mix(col, gold, p * 0.12);

  col = mix(col, mix(bone, gold, clamp(p, 0.0, 1.0) * 0.8), ink * face * (0.72 + 0.38 * day));

  // the edge of the globe: one thin ink line
  float rim = ndv / max(fwidth(ndv), 1e-5);
  col = mix(col, bone, line(rim - 0.5, 1.0 * uPR) * 0.55);

  col = pow(col, vec3(2.2));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export const atmoVert = /* glsl */ `
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const atmoFrag = /* glsl */ `
uniform vec3 uColor;
uniform float uStrength;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vec3 V = normalize(cameraPosition - vPosW);
  float ndv = dot(vNormalW, V);
  // back faces of a slightly larger sphere: bright just outside the limb, fading outwards
  // back faces: ndv is 0 at the outer silhouette and about -0.42 at the planet's limb
  float glow = pow(smoothstep(0.0, -0.42, ndv), 2.2);
  gl_FragColor = vec4(uColor * glow * uStrength, glow * uStrength);
  #include <colorspace_fragment>
}`;

export const dotsVert = /* glsl */ `
attribute float aSeed;
uniform float uSize;
uniform float uPixelRatio;
uniform float uTime;
uniform vec4 uPulses[8];
uniform float uJitter;
varying float vFacing;
varying float vSeed;
varying float vPulse;
varying float vPx;
varying float vCover;
void main() {
  // break up the regular lattice (its rings alias into moiré when dots are only a pixel or two wide)
  vec3 n0 = normalize(position);
  vec3 t1 = normalize(cross(abs(n0.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), n0));
  vec3 t2 = cross(n0, t1);
  float r1 = fract(aSeed * 91.7) - 0.5;
  float r2 = fract(aSeed * 47.3 + 0.37) - 0.5;
  vec3 pos = normalize(n0 + (t1 * r1 + t2 * r2) * uJitter) * length(position);
  vec4 wp = modelMatrix * vec4(pos, 1.0);
  vec3 n = normalize(wp.xyz);
  vec3 V = normalize(cameraPosition - wp.xyz);
  vFacing = dot(n, V);
  vSeed = aSeed;
  float p = 0.0;
  for (int i = 0; i < 8; i++) {
    float d = distance(n, normalize(uPulses[i].xyz));
    p = max(p, uPulses[i].w * smoothstep(0.085, 0.0, d));
  }
  vPulse = clamp(p, 0.0, 1.0);
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  float s = uSize * (0.75 + 0.5 * aSeed) * (1.0 + vPulse * 0.6) * uPixelRatio * (2.2 / -mv.z);
  // never draw a dot smaller than ~2.4 device pixels; fade it instead so the total light stays the same
  float minPx = 2.4;
  // (but never below 0.6: on a small globe the land must still read clearly)
  vCover = s < minPx ? max(0.6, (s * s) / (minPx * minPx)) : 1.0;
  vPx = max(s, minPx);
  gl_PointSize = vPx;
}`;

export const dotsFrag = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uPulseColor;
uniform float uOpacity;
varying float vFacing;
varying float vSeed;
varying float vPulse;
varying float vPx;
varying float vCover;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  // anti-aliased round dot: the soft edge is about one device pixel wide whatever the dot size
  float edge = min(0.5, 1.0 / vPx);
  float a = (1.0 - smoothstep(0.5 - edge, 0.5, d)) * vCover;
  float face = smoothstep(0.0, 0.35, vFacing);
  if (a * face < 0.01) discard;
  vec3 col = mix(uColor, uPulseColor, clamp(vPulse, 0.0, 1.0));
  float bright = (0.62 + 0.38 * vSeed) * (0.4 + 0.6 * face) + vPulse * 0.75;
  gl_FragColor = vec4(col * bright, a * face * uOpacity);
  #include <colorspace_fragment>
}`;

export const starsVert = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform float uPixelRatio;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.65 + 0.35 * sin(uTime * (0.4 + aSeed * 1.3) + aSeed * 40.0);
  vAlpha = (0.25 + 0.75 * aSeed * aSeed) * tw;
  gl_PointSize = (0.8 + 1.8 * aSeed * aSeed) * uPixelRatio;
}`;

export const starsFrag = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  gl_FragColor = vec4(uColor, a * vAlpha * 0.8);
  #include <colorspace_fragment>
}`;

export const finalFrag = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uGrain;
uniform float uVignette;
uniform vec2 uResolution;
varying vec2 vUv;
float rand(vec2 co) { return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  vec2 q = vUv - 0.5;
  q.x *= uResolution.x / uResolution.y;
  float vig = smoothstep(1.05, 0.25, length(q) * (0.9 + uVignette));
  c.rgb *= mix(0.55, 1.0, vig);
  float g = rand(vUv * uResolution + fract(uTime * 7.13)) - 0.5;
  c.rgb += g * uGrain * (0.35 + 0.65 * smoothstep(0.0, 0.25, dot(c.rgb, vec3(0.333))));
  gl_FragColor = vec4(c.rgb, 1.0);
}`;

export const finalVert = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
