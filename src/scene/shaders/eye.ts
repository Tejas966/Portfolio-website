import { config } from '../config';

const n = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const { ray, iris, lids } = config;

/** The black hole that is also an eye: bent rays, a structured iris, and dust for eyelids. Units: r_s = 1. */
export const eye = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 vUv;
out vec4 o;
uniform vec2 uRes, uJitter, uLens, uTan, uShift;
uniform vec3 uCam, uRight, uUp, uForward, uEmber, uBrass, uIce, uTeal;
uniform float uAperture, uDistance, uOpen, uTime;

const float FAR = ${n(ray.farRadius)};
const float INNER = ${n(iris.inner)}, COLLAR = ${n(iris.collarette)}, LIMBUS = ${n(iris.limbus)}, OUTER = ${n(iris.outer)};
const float TAU = 6.2831853;

// ── noise ──────────────────────────────────────────────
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

// ── the iris ───────────────────────────────────────────
struct Matter { vec3 light; float dust; };

Matter irisAt(vec3 p, vec3 dir, float px) {
  float r = length(p.xz);
  if (r < 1.4 || r > OUTER) return Matter(vec3(0.0), 0.0);
  float lr = log(r / INNER);
  float a0 = atan(p.z, p.x);
  // Keplerian shear: inner matter has run further round, so radial streams curl as they fall in.
  float spin = uTime * 0.35 / (sqrt(r) * (r - 1.0));
  float a = a0 + spin + 0.42 * exp(-lr * 1.9);
  float w1 = around(a, lr, 2.1, 1.7, 3.0), w2 = around(a, lr, 7.0, 3.2, 9.0), w3 = around(a, lr, 23.0, 6.0, 15.0);
  a += (w1 - 0.5) * 0.20 + (w2 - 0.5) * 0.055 + (w3 - 0.5) * 0.020;

  // Streams at five scales. Coarse ones bunch the fine ones into bundles, like the fibres of a real iris.
  float f1 = ridge(around(a, lr, 9.0, 0.9, 21.0));
  float f2 = ridge(around(a + 0.012 * f1, lr, 27.0, 1.2, 37.0));
  float f3 = mix(0.30, ridge(around(a, lr, 66.0, 1.6, 51.0)), keep(66.0, r, px));
  float f4 = mix(0.30, ridge(around(a, lr, 150.0, 2.2, 77.0)), keep(150.0, r, px));
  float f5 = mix(0.30, ridge(around(a, lr, 330.0, 3.0, 91.0)), keep(330.0, r, px));
  // Relief: each fibre is lit from one side, like a macro photograph with a low key light.
  float r2 = ridge(around(a + 0.010 + 0.012 * f1, lr, 27.0, 1.2, 37.0)) - f2;
  float r3 = (ridge(around(a + 0.0045, lr, 66.0, 1.6, 51.0)) - f3) * keep(66.0, r, px);
  float relief = clamp(1.0 + 1.15 * r2 + 1.0 * r3, 0.12, 2.4);
  float bundle = 0.35 + 0.65 * f1;
  float fibre = 0.05 + bundle * (0.30 * f2 + 0.42 * f3 * (0.35 + f2) + 0.62 * f4 * (0.25 + f3) + 0.40 * f5 * (0.3 + f4));

  // Crypts: dark lens-shaped openings between bundles. Lanes: cooler dust sheared into arcs.
  float crypt = smoothstep(0.56, 0.70, around(a, lr, 6.5, 3.4, 113.0)) * smoothstep(0.34, 0.50, lr) * smoothstep(1.05, 0.80, lr);
  float arc = a0 + 1.6 * lr;
  float lane = smoothstep(0.48, 0.68, 0.6 * around(arc, lr, 1.7, 6.0, 143.0) + 0.4 * around(arc, lr, 5.0, 17.0, 151.0));
  float knot = smoothstep(0.70, 0.86, around(a, lr, 34.0, 9.0, 171.0)) * f3;

  // Two populations. Warm streams fall towards the collarette; past it, cold matter keeps exact circles.
  // The border frays fibre by fibre: each stream crosses over at its own radius.
  float edge = COLLAR + (w2 - 0.5) * 1.0 + (f2 - 0.35) * 0.45 + (f4 - 0.3) * 0.25;
  float cold = 1.0 - smoothstep(edge - 0.62, edge + 0.40, r);
  // Exact, separate orbits. Each has its own brightness and its own beads of light; some are nearly empty.
  float track = (r - INNER) * 13.0, id = floor(track), at = fract(track) - 0.5;
  float level = pow(hash(ivec3(int(id), 7, 1)), 1.6);
  float line = mix(0.34, exp(-at * at * 26.0), 1.0 - smoothstep(0.022, 0.050, px));
  float ph = a0 + spin * 1.3 + id * 2.4;
  float bead = smoothstep(0.30, 0.75, around(ph, 0.0, 5.0, 0.0, id * 3.7)) * mix(0.8, 0.35 + 2.2 * pow(around(ph, 0.0, 95.0, 0.0, id * 5.1), 2.0), keep(95.0, r, px));
  float haze = 0.10 + 0.22 * around(a0 + spin, lr, 8.0, 34.0, 201.0) + 0.16 * f3;
  float orbit = haze + line * (0.10 + level) * (0.18 + bead) * 1.9;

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
  vec3 cool = mix(uTeal * 0.42, uIce, smoothstep(0.12, 0.85, orbit));

  vec3 light = warm * (warmth * (body * 2.9 + wisps * 6.0) + knot * body * 0.9) * (1.0 - cold)
    + uBrass * vec3(1.05, 0.95, 0.80) * spark * body * body * 5.0 * (1.0 - cold) + cool * orbit * (0.55 + 0.75 * orbit) * cold * rise * 1.5;
  // The collarette itself: a frayed bright seam where chaos becomes order.
  light += mix(uBrass, uIce, 0.35) * exp(-pow((r - edge - 0.05) / 0.30, 2.0)) * (0.02 + 1.9 * f3 * (0.25 + f4)) * relief;
  // Last light of matter that has slipped inside the stable orbit.
  light += mix(uIce, uTeal, 0.35) * 0.07 * (1.0 - rise) * smoothstep(1.6, INNER, r) * f2 * (0.4 + f3) * 2.4;

  // Doppler beaming and gravitational dimming for circular orbits.
  float beta = min(0.62, sqrt(0.5 / max(r - 1.0, 0.6)));
  vec3 vel = vec3(-p.z, 0.0, p.x) / r * beta;
  float shift = sqrt(max(1.0 - 1.0 / r, 0.05)) * sqrt(1.0 - beta * beta) / (1.0 + dot(vel, dir));
  light *= pow(shift * 1.12, ${n(iris.beaming)});

  float dust = clamp(max(cold * rise * (0.45 + 0.35 * line), (1.0 - cold) * (0.30 + 0.55 * fibre + 0.35 * lane)), 0.0, 0.94);
  dust *= rise * (1.0 - smoothstep(LIMBUS - 1.5, OUTER, r));
  return Matter(light, dust);
}

// A few long strands float above the plane, so the iris has relief and parallax like a real one.
Matter strandsAt(vec3 p, float px, float seed) {
  float r = length(p.xz);
  if (r < COLLAR || r > LIMBUS) return Matter(vec3(0.0), 0.0);
  float lr = log(r / INNER);
  float a = atan(p.z, p.x) + uTime * 0.35 / (sqrt(r) * (r - 1.0)) + 0.42 * exp(-lr * 1.9);
  a += (around(a, lr, 3.0, 2.2, seed) - 0.5) * 0.30;
  float s = ridge(around(a, lr, 31.0, 0.9, seed + 5.0));
  float t = smoothstep(0.72, 0.99, s) * smoothstep(0.42, 0.62, around(a, lr, 6.0, 1.6, seed + 2.0)) * (0.4 + 0.6 * mix(0.5, around(a, lr, 130.0, 3.0, seed + 9.0), keep(130.0, r, px)));
  t *= smoothstep(COLLAR, COLLAR + 0.9, r) * (1.0 - smoothstep(LIMBUS - 3.6, LIMBUS - 1.6, r));
  vec3 c = mix(uEmber * vec3(0.8, 0.9, 0.8), uBrass, smoothstep(LIMBUS - 2.0, COLLAR, r));
  return Matter(c * t * 1.5 * pow(INNER / r, 0.8), t * 0.75);
}

// ── background ─────────────────────────────────────────
vec3 stars(vec3 d, float px) {
  vec3 sum = vec3(0.0);
  for (int layer = 0; layer < 2; layer++) {
    float scale = layer == 0 ? 60.0 : 150.0;
    vec3 q = d * scale; ivec3 c = ivec3(floor(q));
    float h = hash(c + layer * 977);
    if (h > 0.985) {
      vec3 at = vec3(hash(c + 11), hash(c + 23), hash(c + 37)) * 0.6 + 0.2;
      float w = max(0.018, px * scale * 0.9);
      vec3 off = (normalize(vec3(c) + at) - d) * scale;   // by direction: depth inside the cell mustn't matter
      float g = exp(-dot(off, off) / (w * w));
      sum += mix(uIce, uBrass, hash(c + 51) * 0.6) * g * (h - 0.985) * 66.0 * min(1.0, 0.0030 / (w * w)) * 0.75;
    }
  }
  return sum;
}

// ── eyelids ────────────────────────────────────────────
// Foreground dust in the image plane. Returns how much light passes; 'rim' is the edge the disc catches.
float lids(vec2 q, out vec3 rim) {
  float ct = cos(${n(lids.tilt)}), st = sin(${n(lids.tilt)});
  q = mat2(ct, -st, st, ct) * q;
  float u = q.x / ${n(lids.halfWidth)};
  float side = q.y > 0.0 ? 1.0 : 0.0;
  // The upper lid peaks towards the nose, the lower one away from it: symmetry would look like a logo.
  float skew = u + (side > 0.5 ? 0.16 : -0.14) * (1.0 - u * u);
  float arch = pow(max(0.0, 1.0 - skew * skew), side > 0.5 ? 0.92 : 1.12);
  float limit = mix(${n(lids.lower)}, ${n(lids.upper)}, side) * arch * uOpen;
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
  return smoothstep(-0.12, 0.55, gap) * shade * smoothstep(1.02, 0.66, abs(u));
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0 + uJitter * 2.0 / uRes - uShift;
  vec2 plane = ndc * uTan * uDistance;                  // image plane through the hole, in r_s
  float px = 2.0 * uTan.y * uDistance / uRes.y;         // one pixel, in r_s

  // Thin lens focused on the front of the pupil.
  vec2 disk = sqrt(uLens.x) * vec2(cos(uLens.y * TAU), sin(uLens.y * TAU)) * uAperture;
  float focus = uDistance - 2.0;
  vec3 pin = normalize(uForward + uRight * ndc.x * uTan.x + uUp * ndc.y * uTan.y);
  vec3 defocus = (uRight * disk.x + uUp * disk.y) * 0.05;
  vec3 origin = uCam + defocus * uDistance;
  vec3 v = normalize(uCam + pin * (focus / dot(pin, uForward)) - origin);

  float tca = -dot(origin, v);
  float b2 = dot(origin, origin) - tca * tca;
  vec3 light = vec3(0.0);
  float clear = 1.0;
  bool captured = false;

  if (b2 < FAR * FAR) {
    vec3 x = origin + v * (tca - sqrt(FAR * FAR - b2));
    vec3 cr = cross(x, v);
    float h2 = dot(cr, cr);
    for (int i = 0; i < ${ray.maxSteps}; i++) {
      float r2 = dot(x, x), r = sqrt(r2);
      if (r < 1.0) { captured = true; break; }
      if (r > FAR * 1.01 && dot(x, v) > 0.0) break;
      float dt = max(${n(ray.minStep)}, ${n(ray.stepScale)} * r * mix(${n(ray.nearScale)}, 1.0, smoothstep(2.0, 5.0, r)));
      vec3 from = x;
      v += x * (-1.5 * h2 / (r2 * r2 * r)) * dt * 0.5;
      x += v * dt;
      r2 = dot(x, x); r = sqrt(r2);
      v += x * (-1.5 * h2 / (r2 * r2 * r)) * dt * 0.5;

      // Sheets: strands above, the iris itself, strands below. Order follows the ray's direction.
      float dir = x.y < from.y ? 1.0 : -1.0;
      for (int s = 0; s < 3; s++) {
        float slope = float(1 - s) * dir * 0.055;
        float g0 = from.y - slope * length(from.xz), g1 = x.y - slope * length(x.xz);
        if (g0 * g1 < 0.0) {
          vec3 at = mix(from, x, g0 / (g0 - g1));
          Matter m;
          if (s == 1) m = irisAt(at, normalize(v), px); else m = strandsAt(at, px, slope > 0.0 ? 300.0 : 400.0);
          light += m.light * clear;
          clear *= 1.0 - m.dust;
        }
      }
      if (clear < 0.01) break;
    }
    // A ray still circling when the steps run out is on the photon sphere: treat it as lost.
    if (!captured && dot(x, x) < FAR * FAR * 0.9 && clear >= 0.01) captured = true;
  }

  vec3 rim;
  float pass = lids(plane, rim);
  vec3 sky = captured ? vec3(0.0) : stars(normalize(v + defocus * 0.72), px / uDistance);   // a smaller blur circle than the true one, or they'd dissolve
  // Dust hides stars close to the eye, and the sky empties again before it reaches the page's text.
  float veil = smoothstep(0.7, 1.2, length(plane / vec2(${n(lids.halfWidth)}, 10.0)));
  float sideways = length(plane / vec2(${n(lids.halfWidth)}, 10.0));
  sky *= 1.0 - smoothstep(1.15, 1.9, sideways);
  light = light * pass + (captured ? vec3(0.0) : rim) * clear + sky * clear * mix(pass * 0.5, 1.0, veil);
  // Alpha marks the pupil, so the print can keep it the darkest thing on the page.
  o = vec4(min(light, vec3(40.0)), captured ? pass * clear : 0.0);
}`;
