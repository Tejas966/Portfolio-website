import { config } from '../config';
import { MAX_WORDS } from '../director';

const n = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const { matter: m, iris } = config;

/** Shared by simulation and drawing. State codes and hash match ledger.ts. */
const common = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

const float PROPOSED = 0.0, CHECKED = 1.0, ACCEPTED = 2.0, VETOED = 3.0;
const float SHELL = ${n(m.shell)}, TAU = 6.2831853;

uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
// 4294967296 is exact in float, so this agrees with the CPU to float precision.
float roll(uint pair, uint generation, uint salt) { return float(pcg(pair + pcg(generation + pcg(salt)))) / 4294967296.0; }
float generationOf(float code) { return floor(code / 4.0); }
float stateOf(float code) { return code - 4.0 * floor(code / 4.0); }

// The exact orbit a transaction is given: one of the cold tracks drawn in the iris.
float trackOf(uint pair, uint g) {
  return ${n(iris.inner)} + (floor(roll(pair, g, 6u) * 16.0) + 0.5) / 13.0;
}
float circular(float r) { return sqrt(${n(m.gm)} * r) / max(r - 1.0, 0.3); }   // Paczyński–Wiita circular speed
`;

/** Shared spawn: where a transaction appears. 'fresh' is 1 at rebirth and lower for the opening population. */
const spawn = /* glsl */ `
vec3 birthplace(uint pair, uint g, float fresh) {
  float a = roll(pair, g, 2u) * TAU, u = roll(pair, g, 3u) * 2.0 - 1.0, k = roll(pair, g, 4u);
  float r = mix(SHELL + 0.4, ${n(m.spawnRadius)}, mix(pow(k, 0.7), 0.72 + 0.28 * k, fresh));
  u *= 0.16 + 0.60 * u * u;                                   // gather towards the plane, thin out above and below
  float c = sqrt(max(0.0, 1.0 - u * u));
  return vec3(cos(a) * c, u, sin(a) * c) * r;
}
`;

export const matterInit = common + spawn + /* glsl */ `
uniform float uSide;
layout(location = 0) out vec4 oPos;   // xyz, seconds in the current state
layout(location = 1) out vec4 oVel;   // xyz, state + 4 × generation
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  uint index = uint(c.y) * uint(uSide) + uint(c.x), pair = index >> 1u;
  float half_ = (index & 1u) == 0u ? 1.0 : -1.0;
  // Open mid-story: some transactions are already settled, the rest are still on their way in.
  if (roll(pair, 0u, 1u) >= ${n(m.vetoRate)} && roll(pair, 0u, 9u) < ${n(m.settledAtStart)}) {
    float r = trackOf(pair, 0u), a = roll(pair, 0u, 2u) * TAU, s = circular(r);
    oPos = vec4(vec3(cos(a), 0.0, sin(a)) * r * half_, 4.0 + roll(pair, 0u, 10u) * ${n(m.lifetime)});
    oVel = vec4(vec3(-sin(a), 0.0, cos(a)) * s * half_, ACCEPTED);
  } else {
    vec3 p = birthplace(pair, 0u, 0.0);
    oPos = vec4(p * half_, roll(pair, 0u, 10u) * 4.0);
    oVel = vec4(vec3(0.0), PROPOSED);
  }
}`;

export const matterStep = common + spawn + /* glsl */ `
uniform sampler2D uPos, uVel;
uniform float uSide, uDt, uTime;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;

vec3 lattice(ivec3 c) {
  uint h = pcg(uint(c.x) + pcg(uint(c.y) + pcg(uint(c.z))));
  return vec3(h & 1023u, (h >> 10u) & 1023u, (h >> 20u) & 1023u) / 511.5 - 1.0;
}
// Gradient noise with its exact derivative in yzw.
vec3 slope(vec3 p) {
  ivec3 i = ivec3(floor(p)); vec3 w = fract(p);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0), du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
  vec3 ga = lattice(i), gb = lattice(i + ivec3(1,0,0)), gc = lattice(i + ivec3(0,1,0)), gd = lattice(i + ivec3(1,1,0));
  vec3 ge = lattice(i + ivec3(0,0,1)), gf = lattice(i + ivec3(1,0,1)), gg = lattice(i + ivec3(0,1,1)), gh = lattice(i + ivec3(1,1,1));
  float va = dot(ga, w), vb = dot(gb, w - vec3(1,0,0)), vc = dot(gc, w - vec3(0,1,0)), vd = dot(gd, w - vec3(1,1,0));
  float ve = dot(ge, w - vec3(0,0,1)), vf = dot(gf, w - vec3(1,0,1)), vg = dot(gg, w - vec3(0,1,1)), vh = dot(gh, w - vec3(1,1,1));
  return ga + u.x * (gb - ga) + u.y * (gc - ga) + u.z * (ge - ga) + u.x * u.y * (ga - gb - gc + gd) + u.y * u.z * (ga - gc - ge + gg)
    + u.z * u.x * (ga - gb - ge + gf) + u.x * u.y * u.z * (-ga + gb + gc - gd + ge - gf - gg + gh)
    + du * (vec3(vb - va, vc - va, ve - va) + u.yzx * vec3(va - vb - vc + vd, va - vc - ve + vg, va - vb - ve + vf)
    + u.zxy * vec3(va - vb - ve + vf, va - vb - vc + vd, va - vc - ve + vg) + u.yzx * u.zxy * (-va + vb + vc - vd + ve - vf - vg + vh));
}
// The cross product of two gradients has zero divergence: the flow swirls but never piles up or thins out.
vec3 curl(vec3 p) { return cross(slope(p), slope(p + vec3(31.4, 17.2, -9.7))); }

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  uint index = uint(c.y) * uint(uSide) + uint(c.x), pair = index >> 1u;
  // Both halves of a pair run the same arithmetic, one mirrored through the hole. They meet the boundary
  // on the same step and share a fate because the numbers are the same, not because something syncs them.
  float half_ = (index & 1u) == 0u ? 1.0 : -1.0;
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVel, c, 0);
  vec3 p = P.xyz * half_, v = V.xyz * half_;
  float age = P.w + uDt, gen = generationOf(V.w), state = stateOf(V.w);
  uint g = uint(gen);
  float r = length(p);
  bool reborn = false;

  if (state == PROPOSED) {
    vec3 drift = uTime * vec3(0.035, 0.05, -0.028);
    vec3 swirl = curl(p * 0.17 + drift) * 2.6 + curl(p * 0.46 - drift * 1.7) * 1.1;
    vec3 around = vec3(-p.z, 0.0, p.x) / max(r, 1.0);
    float pull = ${n(m.inflow)} * (0.55 + 0.9 * roll(pair, g, 7u));
    vec3 want = swirl + around * 0.55 - p / r * pull;
    v += (want - v) * (1.0 - exp(-uDt * 1.4));
    p += v * uDt;
    r = length(p);
    if (r < SHELL) { state = CHECKED; age = 0.0; p *= SHELL / r; }
    else if (r > ${n(m.spawnRadius)} * 1.12) p *= ${n(m.spawnRadius)} * 1.12 / r;
  } else if (state == CHECKED) {
    // Held at the boundary while the rules are applied.
    v *= exp(-uDt * 7.0);
    p += v * uDt;
    if (age > ${n(m.checkTime)}) {
      age = 0.0;
      if (roll(pair, g, 1u) < ${n(m.vetoRate)}) {
        state = VETOED;
        vec3 side = normalize(cross(p, vec3(0.3, 1.0, 0.2))) * (roll(pair, g, 8u) - 0.5);
        v = normalize(p / r + side * 0.9) * ${n(m.vetoSpeed)} * (0.75 + 0.5 * roll(pair, g, 7u));
      } else state = ACCEPTED;
    }
  } else if (state == ACCEPTED) {
    float R = trackOf(pair, g);
    float h = max(length(p.xz), 0.01);
    vec3 er = vec3(p.x, 0.0, p.z) / h, et = vec3(-er.z, 0.0, er.x);
    float vr = dot(v, er), vt = dot(v, et), vy = v.y;
    float life = ${n(m.lifetime)} + 4.0;
    // Sub-steps keep the tight inner orbits exact at any frame rate.
    float dt = uDt / 3.0;
    for (int k = 0; k < 3; k++) {
      float rr = length(vec2(h, p.y));
      float pull = ${n(m.gm)} / ((rr - 1.0) * (rr - 1.0));     // Paczyński–Wiita
      float ar = vt * vt / h - pull * h / rr, ay = -pull * p.y / rr;
      if (age < life) {
        // Critically damped capture onto the assigned orbit; it vanishes once the orbit is reached.
        float w = ${n(m.capture)} * smoothstep(0.0, 1.2, age) + 0.15;
        ar += -w * w * (h - R) - 2.0 * w * vr;
        ay += -w * w * p.y * 2.2 - 2.9 * w * vy;
        vt += (circular(h) - vt) * (1.0 - exp(-dt * 2.2 * w));
      } else {
        vt *= exp(-dt * 0.10);                                 // old matter loses its footing and spirals in
        vt = vt - vr * vt / h * dt;
      }
      vr += ar * dt; vy += ay * dt;
      h = max(h + vr * dt, 0.05); p.y += vy * dt;
      float turn = vt / h * dt, ct = cos(turn), st = sin(turn);
      er = er * ct + et * st;
      er = normalize(er);
      et = vec3(-er.z, 0.0, er.x);
    }
    p = vec3(er.x * h, p.y, er.z * h);
    v = er * vr + et * vt + vec3(0.0, vy, 0.0);
    if (length(p) < 1.15 || age > life + 40.0) reborn = true;
  } else {
    v *= exp(-uDt * 1.1);
    v += curl(p * 0.4) * uDt * 1.2;
    p += v * uDt;
    if (age > ${n(m.ashTime)}) reborn = true;
  }

  if (reborn) {
    gen = mod(gen + 1.0, 128.0);
    p = birthplace(pair, uint(gen), 1.0);
    v = vec3(0.0); age = 0.0; state = PROPOSED;
  }
  oPos = vec4(p * half_, age);
  oVel = vec4(v * half_, state + 4.0 * gen);
}`;

/** Camera, light bending for points, and what stands in front of them. */
const view = common + /* glsl */ `
uniform sampler2D uPos, uVel;
uniform float uSide, uDistance, uTime, uGain, uAperture, uShare, uTall;
uniform vec2 uRes, uTan, uShift;
uniform vec3 uCam, uRight, uUp, uForward;

const vec2 GONE = vec2(9.0);
void hide() { gl_Position = vec4(GONE, 0.0, 1.0); gl_PointSize = 0.0; }
float pixelsPerUnit(float depth) { return uRes.y * 0.5 / (uTan.y * depth); }

// The scene steps back where the page puts its words: left of the eye, or below it on tall screens.
uniform vec4 uWords[${MAX_WORDS}];
uniform int uWordCount;
float quiet(vec2 ndc) {
  float open = uTall > 0.5 ? smoothstep(uShift.y - 0.25, uShift.y - 0.12, ndc.y) : smoothstep(uShift.x - 0.84, uShift.x - 0.42, ndc.x);
  // And it dims around the exact boxes the page reports, so nothing bright ever passes behind a word.
  vec2 aspect = vec2(uRes.x / uRes.y, 1.0);
  for (int i = 0; i < uWordCount; i++) {
    vec2 gap = max(max(uWords[i].xy - ndc, ndc - uWords[i].zw), 0.0) * aspect;
    open *= mix(${n(m.behindWords)}, 1.0, smoothstep(0.02, 0.24, length(gap)));
  }
  return open;
}

// Thin-lens bending: matter behind the hole is pushed outwards, just as the ray-marched disc is.
vec2 bend(vec2 q, float behind) {
  // The square root keeps the pull smooth through the plane of the hole; a hard cut would kink the orbits.
  float b = length(q) + 1e-4, e2 = behind + sqrt(behind * behind + 2.6);
  return q * (b + sqrt(b * b + 4.0 * e2)) / (2.0 * b);
}
`;

export const matterVertex = view + /* glsl */ `
uniform vec3 uEmber, uBrass, uIce, uTeal, uVeto;
uniform float uSparks;
flat out vec3 vColor;
flat out float vSoft;

void main() {
  int side = int(uSide);
  ivec2 c = ivec2(gl_VertexID % side, gl_VertexID / side);
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVel, c, 0);
  uint pair = uint(gl_VertexID) >> 1u, g = uint(generationOf(V.w));
  float state = stateOf(V.w), age = P.w;
  vec3 rel = P.xyz - uCam;
  float depth = dot(rel, uForward), behind = depth - uDistance;
  vec2 q = bend(vec2(dot(P.xyz, uRight), dot(P.xyz, uUp)), behind);
  float r = length(P.xyz), h1 = roll(pair, g, 11u), h2 = roll(pair, g, 12u);

  vec3 color; float light, size = 1.0;
  if (state == PROPOSED) {
    // Dim, saturated and unsteady. It brightens as it nears the boundary.
    float flicker = 0.55 + 0.45 * sin(uTime * (1.1 + 2.6 * h1) + h2 * TAU);
    float near = smoothstep(${n(m.spawnRadius)}, SHELL, r);
    // Fast water shines: the swirls show as currents instead of even dust.
    float speed = length(V.xyz), current = pow(clamp(speed / 2.0, 0.0, 1.7), 2.6);
    color = mix(uEmber, uBrass, 0.03 + 0.26 * h1 * near + 0.07 * current);
    light = (0.16 + 1.5 * near * near) * (0.10 + current) * flicker * smoothstep(0.0, 2.5, age);
    light *= 0.95 + 6.0 * smoothstep(0.988, 1.0, h2);
  } else if (state == CHECKED) {
    float t = age / ${n(m.checkTime)};
    color = mix(uBrass, vec3(1.0, 0.90, 0.70), 0.30);
    // Seen edge-on, a sphere's rim piles up into an outline. Fade it: the boundary is felt, not drawn.
    float facing = abs(dot(P.xyz / max(r, 0.01), uForward));
    light = (0.22 + 7.0 * h2 * h2 * h2 * h2) * smoothstep(0.10, 0.75, facing) * smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.22, 0.75, t));
    size = 1.25;
  } else if (state == ACCEPTED) {
    float settle = smoothstep(2.0, 5.5, age), fall = smoothstep(1.4, 2.6, r);
    // Each orbit keeps its own brightness, and matter bunches along it, so the ring glints instead of glaring.
    float track = trackOf(pair, g), bunch = pow(0.5 + 0.5 * sin(roll(pair, g, 2u) * TAU * 3.0 + track * 37.0), 3.0);
    float level = 0.10 + 0.90 * pow(float(pcg(uint(track * 13.0))) / 4294967296.0, 2.0);
    float glint = 1.0 + 60.0 * smoothstep(0.990, 1.0, h2);
    size = 1.0 + 0.7 * settle * step(0.990, h2);
    color = mix(uTeal * 1.1, uIce, 0.25 + 0.75 * h1);
    light = mix(0.05 + 0.40 * pow(h2, 6.0), 0.16 * level * (0.25 + bunch) * glint, settle) * fall;
  } else {
    float ash = smoothstep(0.7, 1.7, age);
    color = mix(uVeto, vec3(0.16, 0.15, 0.15), ash);
    // Most refusals pass almost unseen; about uSparks of them at a time burn, whatever the particle count.
    float seen = roll(pair, g, 13u) < uSparks ? 1.0 : 0.05;
    light = seen * mix(16.0, 0.30, ash) * (1.0 - smoothstep(${n(m.ashTime)} * 0.55, ${n(m.ashTime)}, age));
    size = mix(1.0 + 1.3 * seen, 1.0, ash);
  }

  // The iris is semi-opaque: matter on its far side shows through only where the streams are thin.
  float side_ = sign(uCam.y);
  if (P.y * side_ < -0.02) {
    vec3 hit = P.xyz - rel * (P.y / rel.y);
    float at = length(hit.xz);
    light *= 1.0 - 0.80 * smoothstep(${n(iris.inner - 0.2)}, ${n(iris.inner + 0.2)}, at) * (1.0 - smoothstep(${n(iris.limbus - 1)}, ${n(iris.limbus + 2)}, at));
  }
  // In front of or behind the hole's shadow.
  if (behind > 0.0 && length(q) < 2.6) light = 0.0;
  // Nothing crosses in front of the pupil: it stays the darkest thing in the picture.
  if (r > 3.0) light *= smoothstep(2.4, 3.3, length(q));

  vec2 screen = q / (uTan * depth) + uShift;
  float words = quiet(screen);
  light *= words;

  // Focus. A minority of points take the full blur circle: they become bokeh, the rest stay fine.
  float bokeh = h1 > 0.93 && state != VETOED ? 1.0 : 0.30;
  float coc = uAperture * 0.05 * uDistance * abs(behind + 2.0) / depth * bokeh * 2.2;
  float px = pixelsPerUnit(depth);
  float base = max(1.35, 0.040 * px) * size;
  float d = min(sqrt(base * base + coc * coc * px * px * 4.0), 34.0);
  if (light < 0.002) { hide(); return; }
  vColor = color * light * uGain * (base * base) / (d * d) * (bokeh > 0.5 ? 1.6 : 1.0);
  vSoft = smoothstep(2.5, 6.0, d);
  gl_PointSize = d + 1.0;
  gl_Position = vec4(screen, 0.0, 1.0);
}`;

export const matterFragment = /* glsl */ `#version 300 es
precision highp float;
flat in vec3 vColor;
flat in float vSoft;
out vec4 o;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  float dot_ = exp(-r * r * 2.6);
  // Out of focus: an even disc with a slightly brighter rim, like a real aperture.
  float disc = (1.0 - smoothstep(0.86, 1.0, r)) * (0.72 + 0.55 * smoothstep(0.55, 0.92, r));
  float a = mix(dot_, disc * 0.8, vSoft);
  if (a < 0.004) discard;
  o = vec4(vColor * a, 0.0);
}`;

/** One faint interference ripple on the boundary for a small share of crossings, drawn flat on the shell. */
export const rippleVertex = view + /* glsl */ `
out vec2 vAt;
flat out float vAge, vAmp;
flat out vec3 vNormal, vCentre;
void main() {
  // Every ripple belongs to a real particle that is being checked right now.
  int index = int(float(gl_VertexID) / uShare), side = int(uSide);
  ivec2 c = ivec2(index % side, index / side);
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVel, c, 0);
  if (stateOf(V.w) != CHECKED) { hide(); vAge = 0.0; vAmp = 0.0; vNormal = vCentre = vec3(0.0); return; }
  vec3 normal = normalize(P.xyz);
  float depth = dot(P.xyz - uCam, uForward), behind = depth - uDistance;
  vec2 q = bend(vec2(dot(P.xyz, uRight), dot(P.xyz, uUp)), behind);
  vec2 ndc = q / (uTan * uDistance) + uShift;
  float words = quiet(ndc);
  vNormal = vec3(dot(normal, uRight), dot(normal, uUp), dot(normal, uForward));
  vCentre = vec3(q, behind);
  vAge = P.w / ${n(m.checkTime)};
  vAmp = (behind > 0.0 ? 0.35 : 1.0) * words * smoothstep(4.2, 6.2, length(q));   // never over the pupil
  gl_PointSize = min(${n(m.rippleRadius)} * 2.0 * pixelsPerUnit(depth), 400.0);
  gl_Position = vec4(q / (uTan * depth) + uShift, 0.0, 1.0);
}`;

export const rippleFragment = /* glsl */ `#version 300 es
precision highp float;
flat in float vAge, vAmp;
flat in vec3 vNormal, vCentre;
uniform vec3 uIce, uBrass;
uniform float uRippleGain;
out vec4 o;
void main() {
  vec2 s = (gl_PointCoord * 2.0 - 1.0) * vec2(1.0, -1.0) * ${n(m.rippleRadius)};
  // Undo the foreshortening, so rings lie on the shell instead of facing the camera.
  float facing = max(abs(vNormal.z), 0.16);
  float along = dot(s, vNormal.xy);
  float rho = sqrt(dot(s, s) + along * along / (facing * facing));
  float front = ${n(m.rippleRadius)} * sqrt(vAge);
  float rings = pow(0.5 + 0.5 * cos((rho - front) * 17.0), 5.0);
  float body = smoothstep(front + 0.05, front - 0.25, rho) * exp(-rho * 0.7) * (1.0 - vAge) * smoothstep(0.0, 0.25, vAge);
  float a = rings * body * vAmp * uRippleGain * smoothstep(0.12, 0.5, facing);
  if (a < 0.0005) discard;
  o = vec4(mix(uIce, uBrass, 0.25) * a, 0.0);
}`;

