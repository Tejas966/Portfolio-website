import { config } from '../config';

const n = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const { iris, lids } = config;

const head = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
const float INNER = ${n(iris.inner)}, COLLAR = ${n(iris.collarette)}, LIMBUS = ${n(iris.limbus)}, OUTER = ${n(iris.outer)};
const float TAU = 6.2831853;

uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float hash(ivec3 p) { return float(pcg(uint(p.x) + pcg(uint(p.y) + pcg(uint(p.z))))) / 4294967295.0; }
float noise(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec4 a = vec4(hash(i), hash(i + ivec3(1,0,0)), hash(i + ivec3(0,1,0)), hash(i + ivec3(1,1,0)));
  vec4 b = vec4(hash(i + ivec3(0,0,1)), hash(i + ivec3(1,0,1)), hash(i + ivec3(0,1,1)), hash(i + ivec3(1,1,1)));
  vec4 c = mix(a, b, f.z); vec2 d = mix(c.xy, c.zw, f.y); return mix(d.x, d.y, f.x);
}
// Gradient noise for streams: value noise shows its lattice as blocks once it's stretched.
float grad(ivec3 c, vec3 f) {
  uint h = pcg(uint(c.x) + pcg(uint(c.y) + pcg(uint(c.z))));
  vec3 g = vec3(h & 1023u, (h >> 10u) & 1023u, (h >> 20u) & 1023u) / 511.5 - 1.0;
  return dot(g, f);
}
float flow(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float x00 = mix(grad(i, f), grad(i + ivec3(1,0,0), f - vec3(1,0,0)), u.x);
  float x10 = mix(grad(i + ivec3(0,1,0), f - vec3(0,1,0)), grad(i + ivec3(1,1,0), f - vec3(1,1,0)), u.x);
  float x01 = mix(grad(i + ivec3(0,0,1), f - vec3(0,0,1)), grad(i + ivec3(1,0,1), f - vec3(1,0,1)), u.x);
  float x11 = mix(grad(i + ivec3(0,1,1), f - vec3(0,1,1)), grad(i + ivec3(1,1,1), f - vec3(1,1,1)), u.x);
  return clamp(0.5 + 0.62 * mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z), 0.0, 1.0);
}
float ridge(float v) { v = 1.0 - min(1.0, abs(v - 0.5) * 3.4); return v * v; }
// Seamless around the circle: 'k' cells per radian across the streams, 'm' cells per e-fold along them.
float around(float a, float lr, float k, float m, float seed) { return flow(vec3(cos(a) * k + seed * 0.371, sin(a) * k + seed * 0.713, lr * m + seed)); }
// Detail finer than a pixel fades to its average instead of sparkling.
float keep(float k, float r, float px) { return 1.0 - smoothstep(0.25, 0.6, k * px / r); }
`;

/**
 * The iris is drawn once into a polar map: angle across, radius up. It is far too much noise to repeat for
 * every ray. It is also too much for one shader: a driver can spend most of a second translating a long one.
 * So a tiny shader draws one field of noise at a time, and a simple one puts the picture together.
 */
export interface Field {
  /** Which field texture, and which of its channels. */
  layer: number; channel: number;
  /** Cells per radian across the streams, cells per e-fold along them, seed, sideways offset. */
  stream: [number, number, number, number];
  /** How strongly each channel of layer 0 (the warp) bends the streams before the noise is read. */
  warp?: [number, number, number, number];
  /** Winds the field into arcs instead of radial streams; `still` ignores the inward curl too. */
  wind?: number; still?: boolean;
}

export const FIELD_LAYERS = 6;
const bend: Field['warp'] = [0.2, 0.055, 0.02, 0];
const strand = (sign: number): Field['warp'] => [0, 0, 0, 0.3 * sign];
export const fields: Field[] = [
  // Layer 0: the warp itself.
  { layer: 0, channel: 0, stream: [2.1, 1.7, 3, 0] }, { layer: 0, channel: 1, stream: [7, 3.2, 9, 0] },
  { layer: 0, channel: 2, stream: [23, 6, 15, 0] }, { layer: 0, channel: 3, stream: [3, 2.2, 300, 0] },
  // Streams at five scales; coarse ones bunch the fine ones into bundles, like the fibres of a real iris.
  { layer: 1, channel: 0, stream: [9, 0.9, 21, 0], warp: bend }, { layer: 1, channel: 1, stream: [27, 1.2, 37, 0], warp: bend },
  { layer: 1, channel: 2, stream: [66, 1.6, 51, 0], warp: bend }, { layer: 1, channel: 3, stream: [150, 2.2, 77, 0], warp: bend },
  // The finest scale, two shifted copies for relief, and crypts.
  { layer: 2, channel: 0, stream: [330, 3, 91, 0], warp: bend }, { layer: 2, channel: 1, stream: [27, 1.2, 37, 0.014], warp: bend },
  { layer: 2, channel: 2, stream: [66, 1.6, 51, 0.0045], warp: bend }, { layer: 2, channel: 3, stream: [6.5, 3.4, 113, 0], warp: bend },
  // Knots, two scales of dust lane, and the haze between the cold orbits.
  { layer: 3, channel: 0, stream: [34, 9, 171, 0], warp: bend }, { layer: 3, channel: 1, stream: [1.7, 6, 143, 0], wind: 1.6, still: true },
  { layer: 3, channel: 2, stream: [5, 17, 151, 0], wind: 1.6, still: true }, { layer: 3, channel: 3, stream: [8, 34, 201, 0], still: true },
  // Loose strands above and below the plane.
  { layer: 4, channel: 0, stream: [31, 0.9, 305, 0], warp: strand(1) }, { layer: 4, channel: 1, stream: [6, 1.6, 302, 0], warp: strand(1) },
  { layer: 4, channel: 2, stream: [130, 3, 309, 0], warp: strand(1) },
  { layer: 5, channel: 0, stream: [31, 0.9, 405, 0], warp: strand(-1) }, { layer: 5, channel: 1, stream: [6, 1.6, 402, 0], warp: strand(-1) },
  { layer: 5, channel: 2, stream: [130, 3, 409, 0], warp: strand(-1) },
];

export const fieldMap = head + /* glsl */ `
uniform sampler2D uWarp;
uniform vec4 uStream, uBend;
uniform float uWind, uCurl;
out vec4 o;
void main() {
  float r = mix(${n(iris.mapInner)}, OUTER, vUv.y), lr = log(r / INNER);
  // Streams curl as they fall in: inner matter has run further round.
  float a = vUv.x * TAU + 0.42 * exp(-lr * 1.9) * uCurl + uWind * lr;
  a += dot(texelFetch(uWarp, ivec2(gl_FragCoord.xy), 0) - 0.5, uBend);
  o = vec4(around(a + uStream.w, lr, uStream.x, uStream.y, uStream.z));
}`;

export const irisMap = head + /* glsl */ `
uniform vec3 uEmber, uBrass, uIce, uTeal;
uniform sampler2D uLayer0, uLayer1, uLayer2, uLayer3, uLayer4, uLayer5;
layout(location = 0) out vec4 oWarm;   // light of the warm streams, and how much they cover
layout(location = 1) out vec4 oRest;   // cold share, cold haze, strands above, strands below

float strands(vec3 f, float r, float px) {
  float t = smoothstep(0.72, 0.99, ridge(f.x)) * smoothstep(0.42, 0.62, f.y) * (0.4 + 0.6 * mix(0.5, f.z, keep(130.0, r, px)));
  return t * smoothstep(COLLAR, COLLAR + 0.9, r) * (1.0 - smoothstep(LIMBUS - 3.6, LIMBUS - 1.6, r));
}

void main() {
  float r = mix(${n(iris.mapInner)}, OUTER, vUv.y), lr = log(r / INNER);
  float px = TAU * r / ${n(iris.mapWidth)} * 1.5;
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 warp = texelFetch(uLayer0, at, 0), f_a = texelFetch(uLayer1, at, 0), f_b = texelFetch(uLayer2, at, 0), f_c = texelFetch(uLayer3, at, 0);
  float w1 = warp.x, w2 = warp.y;
  float f1 = ridge(f_a.x), f2 = ridge(f_a.y);
  float f3 = mix(0.30, ridge(f_a.z), keep(66.0, r, px));
  float f4 = mix(0.30, ridge(f_a.w), keep(150.0, r, px));
  float f5 = mix(0.30, ridge(f_b.x), keep(330.0, r, px));
  // Relief: each fibre is lit from one side, like a macro photograph with a low key light.
  float relief = clamp(1.0 + 1.15 * (ridge(f_b.y) - f2) + 1.0 * (ridge(f_b.z) - f3) * keep(66.0, r, px), 0.12, 2.4);
  float bundle = 0.35 + 0.65 * f1;
  float fibre = 0.05 + bundle * (0.30 * f2 + 0.42 * f3 * (0.35 + f2) + 0.62 * f4 * (0.25 + f3) + 0.40 * f5 * (0.3 + f4));

  // Crypts: dark lens-shaped openings between bundles. Lanes: cooler dust sheared into arcs.
  float crypt = smoothstep(0.56, 0.70, f_b.w) * smoothstep(0.34, 0.50, lr) * smoothstep(1.05, 0.80, lr);
  float lane = smoothstep(0.48, 0.68, 0.6 * f_c.y + 0.4 * f_c.z);
  float knot = smoothstep(0.70, 0.86, f_c.x) * f3;

  // Two populations. Warm streams fall towards the collarette; past it, cold matter keeps exact circles.
  // The border frays fibre by fibre: each stream crosses over at its own radius.
  float edge = COLLAR + (w2 - 0.5) * 1.0 + (f2 - 0.35) * 0.45 + (f4 - 0.3) * 0.25;
  float cold = 1.0 - smoothstep(edge - 0.62, edge + 0.40, r);
  float haze = 0.10 + 0.22 * f_c.w + 0.16 * f3;

  float rise = smoothstep(INNER - 0.22, INNER + 0.12, r);
  float limb = 1.0 - smoothstep(LIMBUS - 1.9, LIMBUS, r + (w1 - 0.5) * 0.7 + (f2 - 0.3) * 0.25);
  float body = pow(INNER / r, 1.0) * limb * (1.0 - 0.55 * smoothstep(LIMBUS - 3.2, LIMBUS - 0.8, r));
  float wisps = 0.006 * smoothstep(LIMBUS - 2.4, LIMBUS, r) * pow(1.0 - smoothstep(LIMBUS - 1.0, OUTER, r), 2.0) * (f1 * f2 * 1.6 + f2 * f3);
  float warmth = pow(fibre * 1.55, 1.35) * relief * (1.0 - 0.85 * crypt) * (1.0 - 0.60 * lane);
  float spark = smoothstep(0.62, 1.0, f3 * (0.4 + f2)) * f4;

  // Temperature: brass where streams gather at the collarette, ember along them, umber at the limbus.
  float heat = clamp(1.10 - 1.25 * smoothstep(0.24, 1.02, lr) + 0.50 * (fibre - 0.4) + 0.35 * (relief - 1.0) - 0.25 * lane, 0.0, 1.0);
  vec3 umber = uEmber * vec3(0.30, 0.42, 0.55);
  vec3 warm = mix(umber, uEmber * vec3(0.92, 0.98, 0.85), smoothstep(0.05, 0.60, heat));
  warm = mix(warm, uBrass * vec3(1.02, 0.95, 0.85), smoothstep(0.55, 1.0, heat));

  vec3 light = warm * (warmth * (body * 2.9 + wisps * 6.0) + knot * body * 0.9) * (1.0 - cold)
    + uBrass * vec3(1.05, 0.95, 0.80) * spark * body * body * 5.0 * (1.0 - cold);
  // The collarette itself: a frayed bright seam where chaos becomes order.
  light += mix(uBrass, uIce, 0.35) * exp(-pow((r - edge - 0.05) / 0.30, 2.0)) * (0.02 + 1.9 * f3 * (0.25 + f4)) * relief;
  // Last light of matter that has slipped inside the stable orbit.
  light += mix(uIce, uTeal, 0.35) * 0.07 * (1.0 - rise) * smoothstep(1.6, INNER, r) * f2 * (0.4 + f3) * 2.4;

  float dust = clamp((1.0 - cold) * (0.30 + 0.55 * fibre + 0.35 * lane), 0.0, 0.94) * rise * (1.0 - smoothstep(LIMBUS - 1.5, OUTER, r));
  oWarm = vec4(light, dust);
  oRest = vec4(cold * rise, haze, strands(texelFetch(uLayer4, at, 0).xyz, r, px), strands(texelFetch(uLayer5, at, 0).xyz, r, px));
}`;

/** The eyelids: light passed (alpha) and the light their edge catches (rgb), over the image plane. */
export const lidMap = head + /* glsl */ `
uniform vec3 uEmber, uBrass;
out vec4 o;
void main() {
  vec2 q = (vUv * 2.0 - 1.0) * vec2(${n(lids.mapHalfWidth)}, ${n(lids.mapHalfHeight)});
  vec3 rim;
  float u = q.x / ${n(lids.halfWidth)};
  float side = q.y > 0.0 ? 1.0 : 0.0;
  // The upper lid peaks towards the nose, the lower one away from it: symmetry would look like a logo.
  float skew = u + (side > 0.5 ? 0.16 : -0.14) * (1.0 - u * u);
  float arch = pow(max(0.0, 1.0 - skew * skew), side > 0.5 ? 0.92 : 1.12);
  float limit = mix(${n(lids.lower)}, ${n(lids.upper)}, side) * arch;
  float ragged = noise(vec3(q * 0.55, 4.0)) * 0.9 + noise(vec3(q * vec2(1.6, 2.4), 8.0)) * 0.45 + noise(vec3(q * vec2(4.5, 6.5), 12.0)) * 0.18;
  float gap = limit - abs(q.y) - (ragged - 0.72) * 0.50 * smoothstep(1.1, 0.2, abs(u));
  float outside = max(0.0, -gap);
  // No outline: the lid is only known by the light it catches and the shadow it throws.
  float strand = ridge(flow(vec3(q.x * 0.55 + q.y * 0.3, q.y * 2.1, 31.0))) * (0.3 + ridge(flow(vec3(q.x * 1.7, q.y * 5.0, 37.0))));
  float reach = smoothstep(1.0, 0.05, abs(u));
  vec3 tone = mix(uEmber * vec3(0.30, 0.45, 0.75), uEmber * vec3(0.75, 1.05, 1.1), exp(-outside * 1.6));
  rim = tone * reach * exp(-outside * 1.15) * (0.004 + 0.060 * strand) * smoothstep(0.7, -0.3, gap);
  float shade = side > 0.5 ? mix(0.10, 1.0, smoothstep(0.0, 3.6, gap)) : mix(0.40, 1.0, smoothstep(0.0, 1.6, gap));
  // What little light reaches the white of the eye: a warm breath in the corners, fading to nothing.
  float white = smoothstep(6.5, 9.5, length(q * vec2(1.0, 1.3))) * smoothstep(0.0, 1.6, gap) * smoothstep(1.0, 0.35, abs(u)) * shade;
  rim += uEmber * vec3(0.42, 0.62, 0.95) * white * (0.026 + 0.040 * noise(vec3(q * vec2(0.5, 1.3), 61.0)));
  // The wet line of the lid, catching the iris in places.
  float wet = exp(-pow((gap - 0.10) / 0.17, 2.0)) * smoothstep(0.35, 0.75, noise(vec3(q.x * 0.55, side * 9.0, 71.0)));
  rim += uEmber * vec3(0.95, 1.25, 1.35) * wet * reach * (side > 0.5 ? 0.030 : 0.075);
  // Fade to nothing before the map ends, so its border never shows.
  vec2 border = smoothstep(vec2(1.0), vec2(0.8), abs(vUv * 2.0 - 1.0));
  o = vec4(rim * border.x * border.y, smoothstep(-0.12, 0.55, gap) * shade * smoothstep(1.02, 0.66, abs(u)));
}`;
