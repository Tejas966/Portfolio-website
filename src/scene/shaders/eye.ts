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
uniform float uDistance, uOpen, uTime, uStep, uLidMix, uIris, uCold, uEye, uMass;
uniform sampler2D uWarm, uRest, uLids;

const float FAR = ${n(ray.farRadius)};
const float INNER = ${n(iris.inner)}, COLLAR = ${n(iris.collarette)}, LIMBUS = ${n(iris.limbus)}, OUTER = ${n(iris.outer)};
const float TAU = 6.2831853;

uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float hash(ivec3 p) { return float(pcg(uint(p.x) + pcg(uint(p.y) + pcg(uint(p.z))))) / 4294967295.0; }

// ── the iris ───────────────────────────────────────────
struct Matter { vec3 light; float dust; };

// Where a point lands on the baked map (iris.ts). The whole iris turns slowly as one: letting inner matter
// really run ahead would wind the fibres to shreds within a minute.
vec2 polar(vec3 p, float r) { return vec2((atan(p.z, p.x) - uTime * 0.012) / TAU, (r - ${n(iris.mapInner)}) / (OUTER - ${n(iris.mapInner)})); }
float blur(float r, float px) { return max(0.0, log2(px * ${n(iris.mapWidth)} / (TAU * r) * 0.38)); }

Matter irisAt(vec3 p, vec3 dir, float px) {
  float r = length(p.xz);
  if (r < 1.4 || r > OUTER) return Matter(vec3(0.0), 0.0);
  vec2 at = polar(p, r);
  float lod = blur(r, px);
  vec4 warm = textureLod(uWarm, at, lod), rest = textureLod(uRest, at, lod);

  // Exact, separate cold orbits. Each has its own brightness; the particles riding them bring the sparkle.
  float track = (r - INNER) * 13.0, id = floor(track), off = fract(track) - 0.5;
  float level = pow(hash(ivec3(int(id), 7, 1)), 1.6);
  float line = mix(0.34, exp(-off * off * 26.0), 1.0 - smoothstep(0.022, 0.050, px));
  float orbit = rest.y + line * (0.10 + level) * 1.05;
  vec3 cool = mix(uTeal * 0.42, uIce, smoothstep(0.12, 0.85, orbit));
  vec3 light = warm.rgb * uIris + cool * orbit * (0.55 + 0.75 * orbit) * rest.x * 1.5 * uCold;

  // Doppler beaming and gravitational dimming for circular orbits.
  float beta = min(0.62, sqrt(0.5 / max(r - 1.0, 0.6)));
  vec3 vel = vec3(-p.z, 0.0, p.x) / r * beta;
  float shift = sqrt(max(1.0 - 1.0 / r, 0.05)) * sqrt(1.0 - beta * beta) / (1.0 + dot(vel, dir));
  light *= pow(shift * 1.12, ${n(iris.beaming)});
  return Matter(light, clamp(warm.a * min(1.0, uIris * 2.0) + rest.x * (0.45 + 0.35 * line) * min(1.0, uCold * 2.0), 0.0, 0.94));
}

// A few long strands float above the plane, so the iris has relief and parallax like a real one.
Matter strandsAt(vec3 p, float px, bool above) {
  float r = length(p.xz);
  if (r < COLLAR || r > LIMBUS) return Matter(vec3(0.0), 0.0);
  vec2 rest = textureLod(uRest, polar(p, r), blur(r, px)).zw;
  float t = above ? rest.x : rest.y;
  vec3 c = mix(uEmber * vec3(0.8, 0.9, 0.8), uBrass, smoothstep(LIMBUS - 2.0, COLLAR, r));
  return Matter(c * t * 1.5 * pow(INNER / r, 0.8) * uIris, t * 0.75 * min(1.0, uIris * 2.0));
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
      sum += mix(uIce, uBrass, hash(c + 51) * 0.6) * g * (h - 0.985) * 66.0 * min(1.0, 0.0030 / (w * w)) * 0.5;
    }
  }
  return sum;
}

// ── eyelids ────────────────────────────────────────────
// Foreground dust in the image plane, also baked. Closing the eye squeezes the map towards its axis.
float lids(vec2 q, out vec3 rim) {
  float ct = cos(${n(lids.tilt)}), st = sin(${n(lids.tilt)});
  q = mat2(ct, -st, st, ct) * q;
  vec2 at = vec2(q.x / ${n(lids.mapHalfWidth)}, q.y / (${n(lids.mapHalfHeight)} * max(uOpen, 0.02))) * 0.5 + 0.5;
  if (any(lessThan(at, vec2(0.0))) || any(greaterThan(at, vec2(1.0)))) { rim = vec3(0.0); return 0.0; }
  vec4 m = textureLod(uLids, at, 0.0);
  rim = m.rgb;
  return m.a;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0 + uJitter * 2.0 / uRes - uShift;
  vec2 plane = ndc * uTan * uDistance;                  // image plane through the hole, in r_s
  float px = 2.0 * uTan.y * uDistance / uRes.y;         // one pixel, in r_s

  // Thin lens focused on the front of the pupil.
  vec2 disk = sqrt(uLens.x) * vec2(cos(uLens.y * TAU), sin(uLens.y * TAU)) * ${n(config.lensJitter)};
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
  int passes = 0;

  if (uEye > 0.002 && b2 < FAR * FAR) {
    vec3 x = origin + v * max(0.0, tca - sqrt(FAR * FAR - b2));
    vec3 cr = cross(x, v);
    float h2 = dot(cr, cr) * uMass;
    for (int i = 0; i < ${ray.maxSteps}; i++) {
      float r2 = dot(x, x), r = sqrt(r2);
      if (r < 1.0) { captured = true; break; }
      if (r > FAR * 1.01 && dot(x, v) > 0.0) break;
      float dt = max(${n(ray.minStep)}, ${n(ray.stepScale)} * uStep * r * mix(${n(ray.nearScale)}, 1.0, smoothstep(2.0, 5.0, r)));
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
          Matter m = Matter(vec3(0.0), 0.0);
          if (s == 1) {
            // From the third image on, the iris is thinner than any pixel: it only breaks into dashes.
            // (A plain branch on purpose: 'continue' in this nested loop could hang an NVIDIA driver.)
            passes++;
            if (passes < 3) m = irisAt(at, normalize(v), px);
          } else m = strandsAt(at, px, slope > 0.0);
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
  pass = mix(1.0, pass, uLidMix);
  rim *= uLidMix * uIris;
  vec3 sky = captured ? vec3(0.0) : stars(normalize(v + defocus * 0.72), px / uDistance);   // a smaller blur circle than the true one, or they'd dissolve
  // Dust hides stars close to the eye, and the sky empties again before it reaches the page's text.
  float veil = smoothstep(0.7, 1.2, length(plane / vec2(${n(lids.halfWidth)}, 10.0)));
  float sideways = length(plane / vec2(${n(lids.halfWidth)}, 10.0));
  sky *= 1.0 - smoothstep(1.15, 1.9, sideways);
  sky *= min(1.0, uIris * 2.0);
  light = uEye * (light * pass + (captured ? vec3(0.0) : rim) * clear + sky * clear * mix(pass * 0.5, 1.0, veil));
  // Alpha marks the pupil, so the print can keep it the darkest thing on the page.
  o = vec4(min(light, vec3(40.0)), captured ? pass * clear * min(1.0, uEye) : 0.0);
}`;
