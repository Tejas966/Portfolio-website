import { config } from '../config';
import { SURVEY_COUNT, SURVEY_FLAGGED, SURVEY_STRIDE } from '../formations';

const n = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const { matter: m, iris, rings, survey, sign, rest, note } = config;

/** One particle in three may show its ripple. */
export const RIPPLE_STRIDE = 3;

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
uniform sampler2D uPos, uVel;         // an older, smaller or larger population to carry over
uniform int uKept, uOldSide;
layout(location = 0) out vec4 oPos;   // xyz, seconds in the current state
layout(location = 1) out vec4 oVel;   // xyz, state + 4 × generation
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  uint index = uint(c.y) * uint(uSide) + uint(c.x), pair = index >> 1u;
  if (int(index) < uKept) {
    ivec2 old = ivec2(int(index) % uOldSide, int(index) / uOldSide);
    oPos = texelFetch(uPos, old, 0); oVel = texelFetch(uVel, old, 0);
    return;
  }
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

/** Carries the offsets of a population over to a new texture size; newcomers start with none. */
export const matterCarry = common + /* glsl */ `
uniform sampler2D uPos, uVel;
uniform float uSide;
uniform int uKept, uOldSide;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;
void main() {
  int index = int(gl_FragCoord.y) * int(uSide) + int(gl_FragCoord.x);
  ivec2 old = ivec2(index % uOldSide, index / uOldSide);
  oPos = index < uKept ? texelFetch(uPos, old, 0) : vec4(0.0);
  oVel = index < uKept ? texelFetch(uVel, old, 0) : vec4(0.0);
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
// Arnold–Beltrami–Childress flow: smaller eddies, also free of divergence, for the price of a few sines.
vec3 eddies(vec3 p) { return vec3(sin(p.z) + 0.8 * cos(p.y), 0.9 * sin(p.x) + cos(p.z), 0.8 * sin(p.y) + 0.9 * cos(p.x)); }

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
  vec3 drift = uTime * vec3(0.035, 0.05, -0.028);
  // Read once for every state: each extra copy of the noise costs the browser a visible pause to compile.
  vec3 swirl = curl(p * 0.19 + drift) * 2.7 + eddies(p.yzx * 0.85 + drift * 5.0) * 0.32;

  if (state == PROPOSED) {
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
    v += swirl * uDt * 0.5;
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

/**
 * Second pass: how far each particle is drawn from where physics has it. The ledger's own state is never
 * touched, so pairs stay exact while matter takes a shape. The offset is a critically damped spring, and it
 * knows the target's speed, so nothing jumps and moving shapes don't lag.
 */
export const matterShape = common + /* glsl */ `
uniform sampler2D uPos, uVel, uPrevPos, uPrevVel, uOff, uOffVel, uSign, uNoteList;
uniform float uSide, uDt, uTime, uNote, uNoteTurn;
uniform vec4 uForms;   // rings, survey, sign, rest
uniform vec3 uSignCam, uSignRight, uSignUp, uSignForward;
layout(location = 0) out vec4 oOff;
layout(location = 1) out vec4 oOffVel;

float unit(uint i, uint salt) { return float(pcg(i + pcg(salt))) / 4294967296.0; }
bool missing(float k, float slot) { return unit(uint(k) * 512u + uint(slot), 61u) < ${n(rings.empty)}; }

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  uint index = uint(c.y) * uint(uSide) + uint(c.x);
  ivec2 list = ivec2(int(index % 128u), int((index / 128u) % 128u));
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVel, c, 0), was = texelFetch(uPrevPos, c, 0);
  vec3 e = texelFetch(uOff, c, 0).xyz, ev = texelFetch(uOffVel, c, 0).xyz, p = P.xyz, v = V.xyz;
  vec3 goal = vec3(0.0), goalV = vec3(0.0);
  float shaped = max(max(uForms.x, uForms.y), max(uForms.z, uForms.w));

  // Rebirth moves the physics to the far dark. In a shape, the drawn particle stays where it was.
  if (generationOf(texelFetch(uPrevVel, c, 0).w) != generationOf(V.w) && shaped > 0.01) e += was.xyz - p;

  if (uForms.x > 0.0 && stateOf(V.w) == ACCEPTED) {
    // Rows of slots. A missing figure leaves its slot empty; nothing is moved in to hide it.
    float first = ${n(rings.first)}, last = first + ${n(rings.gap * (rings.count - 1))};
    float k = floor((sqrt(mix(first * first, last * last, unit(index, 41u))) - first) / ${n(rings.gap)} + 0.5);
    float slots = ${n(rings.slots)} + k * ${n(rings.slotsPerRing)}, a = unit(index, 42u) * slots, slot = floor(a);
    for (int i = 0; i < 4 && missing(k, slot); i++) slot = mod(slot + 1.0, slots);
    float row = floor(unit(index, 43u) * 3.0) - 1.0, r = first + k * ${n(rings.gap)} + row * 0.17;
    float w = circular(r) / r * 0.8, turn = (slot + 0.08 + 0.84 * fract(a)) / slots * TAU + uTime * w;
    vec3 at = vec3(cos(turn) * r, (k - ${n((rings.count - 1) / 2)}) * ${n(rings.rise)}, sin(turn) * r);
    goal += uForms.x * (at - p);
    goalV += uForms.x * (vec3(-at.z, 0.0, at.x) * w - v);
  }
  if (uForms.y > 0.0) {
    uint place = (index % ${SURVEY_COUNT}u * ${SURVEY_STRIDE}u + 13u) % ${SURVEY_COUNT}u;
    float r = sqrt(mix(${n(survey.inner ** 2)}, ${n(survey.outer ** 2)}, (float(place) + 0.5) / ${n(SURVEY_COUNT)}));
    float turn = float(place) * 2.39996323 + uTime * 0.006;
    goal += uForms.y * (vec3(cos(turn), 0.0, sin(turn)) * r - p);
    goalV -= uForms.y * v;
  }
  if (uForms.z > 0.0) {
    // On the rays of one camera, each at its own depth: letters from there, scatter from anywhere else.
    vec2 ink = texelFetch(uSign, list, 0).xy + (vec2(unit(index, 51u), unit(index, 52u)) - 0.5) * 0.012;
    float depth = ${n(sign.distance)} + (unit(index, 23u) - 0.5) * ${n(sign.depth * 2)};
    vec3 ray = uSignForward * ${n(sign.distance)} + (uSignRight * ink.x + uSignUp * ink.y) * ${n(sign.size)};
    goal += uForms.z * (uSignCam + ray * depth / ${n(sign.distance)} - p);
    goalV -= uForms.z * v;
  }
  if (uForms.w > 0.0) {
    float turn = unit(index, 71u) * TAU, r = ${n(rest.radius)} + (unit(index, 72u) + unit(index, 73u) - 1.0) * 0.05, w = 0.0;
    if (index < 2u) { w = 0.16; turn = uTime * w + float(index) * 3.14159265; r = ${n(rest.orbit)}; }   // the last pair, still turning
    vec3 at = vec3(cos(turn), 0.0, sin(turn)) * r;
    goal += uForms.w * (at - p);
    goalV += uForms.w * (vec3(-at.z, 0.0, at.x) * w - v);
  }
  if (uNote > 0.0 && index % 4u == 0u) {
    vec2 ink = texelFetch(uNoteList, list, 0).xy;
    vec3 at = vec3(ink.x * cos(uNoteTurn) + ink.y * sin(uNoteTurn), 0.12, ink.y * cos(uNoteTurn) - ink.x * sin(uNoteTurn));
    goal = mix(goal, at - p, uNote);
    goalV = mix(goalV, -v, uNote);
  }

  float rate = ${n(config.shapeRate)} * (0.65 + 0.9 * unit(index, 81u));
  ev += (rate * rate * (goal - e) + 2.0 * rate * (goalV - ev)) * uDt;
  oOff = vec4(e + ev * uDt, 0.0);
  oOffVel = vec4(ev, 0.0);
}`;

/** Camera, light bending for points, and what stands in front of them. */
const view = common + /* glsl */ `
uniform sampler2D uPos, uVel;
uniform float uSide, uDistance, uTime, uGain, uAperture, uFocus, uMass, uDust;
uniform vec2 uRes, uTan, uShift;
uniform vec3 uCam, uRight, uUp, uForward;

const vec2 GONE = vec2(9.0);
void hide() { gl_Position = vec4(GONE, 0.0, 1.0); gl_PointSize = 0.0; }
float pixelsPerUnit(float depth) { return uRes.y * 0.5 / (uTan.y * depth); }

// Thin-lens bending: matter behind the hole is pushed outwards, just as the ray-marched disc is.
vec2 bend(vec2 q, float behind) {
  // The square root keeps the pull smooth through the plane of the hole; a hard cut would kink the orbits.
  float b = length(q) + 1e-4, e2 = (behind + sqrt(behind * behind + 2.6)) * uMass;
  return q * (b + sqrt(b * b + 4.0 * e2)) / (2.0 * b);
}
`;

export const matterVertex = view + /* glsl */ `
uniform sampler2D uOff;
uniform vec4 uForms;
uniform float uNote, uPerPoint, uJoined, uFlight;
uniform int uKnown;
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
  uint index = uint(gl_VertexID);
  vec3 at = P.xyz + texelFetch(uOff, c, 0).xyz, rel = at - uCam;
  float depth = dot(rel, uForward), behind = depth - uDistance;
  if (depth < 1.0) { hide(); return; }
  vec2 q = bend(vec2(dot(at, uRight), dot(at, uUp)), behind);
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
    vec3 hit = at - rel * (at.y / rel.y);
    float from = length(hit.xz);
    light *= 1.0 - 0.80 * smoothstep(${n(iris.inner - 0.2)}, ${n(iris.inner + 0.2)}, from) * (1.0 - smoothstep(${n(iris.limbus - 1)}, ${n(iris.limbus + 2)}, from));
  }
  // Nothing crosses in front of the pupil: it stays the darkest thing in the picture.
  if (length(at) > 3.0) light *= smoothstep(2.4, 3.3, length(q));

  // Shapes take over a particle's light as they take over its place.
  float inRings = state == ACCEPTED ? uForms.x : 0.0, inNote = index % 4u == 0u ? uNote : 0.0;
  float formed = max(max(inRings, uForms.y), max(max(uForms.z, uForms.w), inNote));
  vec3 lit = color * light * uDust * (1.0 - formed);
  float fixedSize = 0.0;
  if (inRings > 0.0) lit += inRings * mix(uTeal * 1.3, uIce, 0.30 + 0.70 * h2) * ${n(rings.light)} * (0.45 + 0.9 * h1 * h1);
  if (uForms.y > 0.0) {
    uint point = index % ${SURVEY_COUNT}u;
    float own = float(pcg(point + 5u)) / 4294967296.0;
    bool flagged = point < ${SURVEY_FLAGGED}u;   // for a person to look at: brass, most of them faint, never red
    lit += uForms.y * uPerPoint * ${n(survey.light)} * (flagged ? uBrass * ${n(survey.flagged)} * (0.22 + 1.6 * own * own * own * own) : mix(uTeal, uIce, 0.55) * (0.16 + 0.22 * own));
    fixedSize = flagged ? 1.35 : 1.0;
  }
  if (uForms.z > 0.0) lit += uForms.z * mix(uIce, vec3(1.0), 0.25) * ${n(sign.light)} * (0.22 + 0.5 * h2 * h2 + (h2 > 0.95 ? 5.0 * h1 : 0.0));
  if (uForms.w > 0.0) {
    lit += uForms.w * mix(uIce, uBrass, 0.10 + 0.25 * h1) * ${n(rest.light)} * (0.4 + h2);
    if (index < 2u) { lit = uForms.w * (index == 0u ? uIce : uBrass) * 5.0 / uGain; size = 3.4; }
  }
  lit += inNote * uIce * ${n(note.light)};
  // Hidden by the hole's shadow.
  if (uMass > 0.3 && behind > 0.0 && length(q) < 2.6) lit = vec3(0.0);
  lit *= smoothstep(1.0, 4.0, depth);
  lit *= 1.0 - ${n(config.flightDim)} * uFlight;
  // On its way to a shape, matter keeps clear of the pupil too.
  lit *= mix(1.0, smoothstep(2.4, 3.3, length(q)), uFlight * min(uMass, 1.0));
  if (gl_VertexID >= uKnown) lit *= uJoined;   // joining or leaving as quality changes

  vec2 screen = q / (uTan * depth) + uShift;
  // Focus. A minority of points take the full blur circle: they become bokeh, the rest stay finer.
  float bokeh = h1 > 0.93 && state != VETOED ? 1.0 : 0.30;
  float coc = uAperture * 0.11 * uDistance * abs(behind - uFocus) / depth * mix(bokeh, 0.8, formed) * (1.0 - inNote);
  float px = pixelsPerUnit(depth);
  float base = max(1.35, 0.040 * px) * size;
  if (fixedSize > 0.0) base = mix(base, max(1.9, 0.075 * px) * fixedSize, uForms.y);
  if (uForms.z > 0.0) base = mix(base, h2 > 0.95 ? 2.0 + 1.6 * h1 : 1.4, uForms.z);
  base = mix(base, 1.5, inNote);
  float d = min(sqrt(base * base + coc * coc * px * px * 4.0), 56.0);
  // Big soft discs are expensive. Draw fewer of them, each brighter: the same light for a bounded cost.
  float keep = min(1.0, pow(max(${n(m.fillSize)}, base * 1.6) / d, 2.0));
  if (index >= 2u && roll(pair, g, 14u + (index & 1u)) > keep) { hide(); return; }
  if (max(lit.r, max(lit.g, lit.b)) < 0.002 || any(greaterThan(abs(screen), vec2(1.15)))) { hide(); return; }
  vColor = lit * uGain * (base * base) / (d * d * keep) * (bokeh > 0.5 ? 1.6 : 1.0);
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
  // Always the same ones, so none appear or vanish when the particle count changes.
  int index = gl_VertexID * ${RIPPLE_STRIDE}, side = int(uSide);
  ivec2 c = ivec2(index % side, index / side);
  vec4 P = texelFetch(uPos, c, 0), V = texelFetch(uVel, c, 0);
  if (stateOf(V.w) != CHECKED) { hide(); vAge = 0.0; vAmp = 0.0; vNormal = vCentre = vec3(0.0); return; }
  vec3 normal = normalize(P.xyz);
  float depth = dot(P.xyz - uCam, uForward), behind = depth - uDistance;
  vec2 q = bend(vec2(dot(P.xyz, uRight), dot(P.xyz, uUp)), behind);
  if (depth < 1.0) { hide(); vAge = 0.0; vAmp = 0.0; vNormal = vCentre = vec3(0.0); return; }
  vNormal = vec3(dot(normal, uRight), dot(normal, uUp), dot(normal, uForward));
  vCentre = vec3(q, behind);
  vAge = P.w / ${n(m.checkTime)};
  vAmp = (behind > 0.0 ? 0.35 : 1.0) * uDust * smoothstep(4.2, 6.2, length(q));   // never over the pupil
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


/** The one large ember of Chapter I and its partner on the far side: approach, refusal, fragments, ripple. */
export const emberVertex = view + /* glsl */ `
uniform vec3 uTarget, uEmber, uBrass, uVeto, uIce;
uniform float uApproach, uSince, uLight;
flat out vec3 vColor;
flat out vec4 vRing;   // normal in view space, seconds since; w < 0 marks an ordinary point
float unit(uint i, uint salt) { return float(pcg(i + pcg(salt))) / 4294967296.0; }

vec3 path(float u) {
  vec3 out_ = normalize(uTarget), side = normalize(cross(out_, vec3(0.2, 1.0, 0.1))), up = cross(side, out_);
  float left = 1.0 - u;
  return uTarget + out_ * 9.0 * pow(left, 1.35) + side * sin(left * 4.2) * 2.4 * left + up * sin(left * 2.7 + 0.6) * 1.8 * left;
}

void main() {
  uint i = uint(gl_VertexID);
  float half_ = gl_InstanceID == 0 ? 1.0 : -1.0, u = clamp(uApproach, 0.0, 1.0);
  bool refused = uSince >= 0.0;
  vec3 at, color; float light, size;
  vRing = vec4(0.0, 0.0, 0.0, -1.0);
  float fade = smoothstep(0.0, 0.18, u) * uLight;
  if (i == 1u) {
    // The boundary answers: one wide, faint ripple.
    if (!refused || uSince > 2.4) { hide(); vColor = vec3(0.0); return; }
    vec3 normal = normalize(uTarget) * half_;
    at = uTarget; size = 9.0; light = 0.30;
    color = mix(uIce, uBrass, 0.2);
    vRing = vec4(dot(normal, uRight), dot(normal, uUp), dot(normal, uForward), uSince / 2.4);
  } else if (!refused) {
    float lag = i == 0u ? 0.0 : unit(i, 3u) * unit(i, 3u) * 0.30 * smoothstep(1.0, 0.75, u) + 0.004;
    vec3 loose = (vec3(unit(i, 4u), unit(i, 5u), unit(i, 6u)) - 0.5) * (0.12 + lag * 2.2);
    at = path(u - lag) + (i == 0u ? vec3(0.0) : loose);
    // Held for a moment at the boundary: the brief white-gold of being checked.
    float checked = smoothstep(0.90, 0.985, u);
    color = i == 0u ? mix(mix(uEmber, uBrass, 0.35), vec3(1.0, 0.90, 0.70), checked * 0.7) : mix(uEmber, uBrass, unit(i, 7u) * 0.3);
    light = i == 0u ? 2.6 + 1.6 * checked : 0.55 * (1.0 - lag * 3.0);
    size = i == 0u ? 0.62 : 0.10 + 0.10 * unit(i, 8u);
  } else {
    vec3 spread = normalize(uTarget) * 1.1 + (vec3(unit(i, 9u), unit(i, 10u), unit(i, 11u)) - 0.5) * 2.2;
    float speed = i == 0u ? 2.4 : 1.2 + 5.5 * unit(i, 12u) * unit(i, 12u);
    at = uTarget + (i == 0u ? normalize(uTarget) : normalize(spread)) * speed * (1.0 - exp(-uSince * 0.9)) / 0.9;
    float ash = smoothstep(0.7, 2.6, uSince * (0.7 + 0.6 * unit(i, 13u)));
    color = mix(uVeto, vec3(0.13, 0.12, 0.12), ash);
    light = (i == 0u ? 4.2 : 2.0) * mix(1.0, 0.10, ash) * (1.0 - smoothstep(3.5, 6.0, uSince));
    size = i == 0u ? 0.62 : 0.07 + 0.13 * unit(i, 8u);
  }
  at *= half_;
  vec3 rel = at - uCam;
  float depth = dot(rel, uForward), behind = depth - uDistance;
  if (depth < 1.0) { hide(); vColor = vec3(0.0); return; }
  vec2 q = bend(vec2(dot(at, uRight), dot(at, uUp)), behind);
  float px = pixelsPerUnit(depth), base = max(size * px, 1.4);
  float coc = uAperture * 0.11 * uDistance * abs(behind - uFocus) / depth;
  float d = i == 1u ? min(base, 700.0) : min(sqrt(base * base + coc * coc * px * px * 4.0), 90.0);
  vColor = color * light * fade * (i == 1u ? 1.0 : base * base / (d * d)) * (half_ < 0.0 ? 0.35 : 1.0);
  if (max(vColor.r, vColor.b) < 0.002) { hide(); return; }
  gl_PointSize = d;
  gl_Position = vec4(q / (uTan * depth) + uShift, 0.0, 1.0);
}`;

export const emberFragment = /* glsl */ `#version 300 es
precision highp float;
flat in vec3 vColor;
flat in vec4 vRing;
out vec4 o;
void main() {
  vec2 s = gl_PointCoord * 2.0 - 1.0;
  float a;
  if (vRing.w >= 0.0) {
    s.y = -s.y;
    float facing = max(abs(vRing.z), 0.16), along = dot(s, vRing.xy);
    float rho = sqrt(dot(s, s) + along * along / (facing * facing)), front = 0.95 * sqrt(vRing.w);
    a = pow(0.5 + 0.5 * cos((rho - front) * 62.0), 4.0) * smoothstep(front + 0.02, front - 0.22, rho) * (1.0 - vRing.w) * exp(-rho * 1.6);
  } else {
    float r = length(s);
    a = exp(-r * r * 9.0) * 1.0 + exp(-r * r * 2.4) * 0.16 * (1.0 - smoothstep(0.8, 1.0, r));   // hot core, soft halo
  }
  if (a < 0.002) discard;
  o = vec4(vColor * a, 0.0);
}`;
