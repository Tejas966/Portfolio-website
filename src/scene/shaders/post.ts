import { config } from '../config';
import { MAX_WORDS } from '../director';

export const fullscreen = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const head = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
`;

export const accumulate = head + /* glsl */ `
uniform sampler2D uPrev, uNow;
uniform float uBlend;
// One invalid pixel would stay in a running average for ever and bloom across the frame, so none gets in.
// Written as a range test: compilers may assume NaN never happens and drop isnan().
vec4 sane(vec4 c) { return all(greaterThanEqual(c, vec4(0.0))) && all(lessThanEqual(c, vec4(64.0))) ? c : vec4(0.0); }
void main() { o = mix(sane(texture(uPrev, vUv)), sane(texture(uNow, vUv)), uBlend); }`;

/** 13-tap downsample; the first level tames isolated bright pixels so they can't sparkle. */
export const bloomDown = head + /* glsl */ `
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uFirst;
vec4 s(float x, float y) {
  vec4 c = texture(uSrc, vUv + vec2(x, y) * uTexel);
  return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.15) : c;
}
void main() {
  vec4 c = s(0.,0.) * .125;
  c += (s(-2.,-2.) + s(2.,-2.) + s(-2.,2.) + s(2.,2.)) * .03125;
  c += (s(0.,-2.) + s(-2.,0.) + s(2.,0.) + s(0.,2.)) * .0625;
  c += (s(-1.,-1.) + s(1.,-1.) + s(-1.,1.) + s(1.,1.)) * .125;
  o = c;
}`;

export const bloomUp = head + /* glsl */ `
uniform sampler2D uSrc;
uniform vec2 uTexel;
vec3 s(float x, float y) { return texture(uSrc, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = s(0.,0.) * 4.0 + (s(-1.,0.) + s(1.,0.) + s(0.,-1.) + s(0.,1.)) * 2.0 + s(-1.,-1.) + s(1.,-1.) + s(-1.,1.) + s(1.,1.);
  o = vec4(c / 16.0, 1.0);
}`;

/** Throws the ray-marched eye out of focus: an even disc of light, taken from smaller copies as it grows. */
export const defocus = head + /* glsl */ `
uniform sampler2D uSharp, uHalf, uQuarter;
uniform vec2 uRes;
uniform float uRadius;   // pixels
void main() {
  vec4 sum = vec4(0.0);
  float level = clamp(log2(max(uRadius, 1.0) / 5.0), 0.0, 2.0);
  for (int i = 0; i < 44; i++) {
    float r = sqrt((float(i) + 0.5) / 44.0), a = float(i) * 2.3999632;
    vec2 at = vUv + vec2(cos(a), sin(a)) * r * uRadius / uRes;
    vec4 c = level < 1.0 ? mix(texture(uSharp, at), texture(uHalf, at), level) : mix(texture(uHalf, at), texture(uQuarter, at), level - 1.0);
    sum += c * (0.8 + 0.4 * r);
  }
  o = sum / 47.0;
}`;

/** Lens, film and print: corner aberration, bloom, vignette, tone curve on the brightest channel, grain. */
export const grade = head + /* glsl */ `
uniform sampler2D uSrc, uBloom;
uniform vec2 uRes, uCentre;
uniform float uExposure, uBloomMix, uVignette, uAberration, uGrain, uTime;
uniform vec3 uVoid, uShadow;
uniform vec4 uWords[${MAX_WORDS}];
uniform float uCap, uGlow;

uint pcg(uint v) { uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
float rnd(uvec2 p, uint k) { return float(pcg(p.x + pcg(p.y + pcg(k)))) / 4294967295.0; }

// Curving only the peak channel rolls highlights off without shifting their hue.
vec3 film(vec3 c) {
  float peak = max(c.r, max(c.g, c.b)) + 1e-6;
  float x = peak * 0.92;
  float m = x * (1.0 + x * 0.08) / (1.0 + x);
  vec3 hue = c / peak;
  return m * mix(hue, vec3(dot(hue, vec3(.2126, .7152, .0722))), smoothstep(0.80, 1.3, m) * 0.18);
}

void main() {
  vec2 d = vUv - 0.5;
  float edge = dot(d, d) * 2.0;                         // 0 at centre, 1 in the corners
  vec2 ca = d * uAberration * smoothstep(0.35, 1.0, edge) * 2.0;
  vec3 c = vec3(texture(uSrc, vUv + ca).r, texture(uSrc, vUv).g, texture(uSrc, vUv - ca).b);
  c += texture(uBloom, vUv).rgb * uBloomMix;
  c *= uExposure * (1.0 - uVignette * smoothstep(0.15, 1.1, edge));
  c = film(c);
  // Behind the page's words light can rise only to a fixed level, however bright the scene is there.
  vec2 ndc = vUv * 2.0 - 1.0;
  float near_ = 0.0;
  for (int i = 0; i < ${MAX_WORDS}; i++) {   // fixed length: unused boxes lie far outside the frame
    vec2 gap = max(max(uWords[i].xy - ndc, ndc - uWords[i].zw), 0.0) * vec2(uRes.x / uRes.y, 1.0);
    near_ = max(near_, 1.0 - smoothstep(0.015, ${config.wordFade}, length(gap)));
  }
  float peak = max(c.r, max(c.g, c.b));
  c *= mix(1.0, uCap / (uCap + peak), near_);
  // The black point is the page's own void, cooled slightly towards the eye.
  float near = exp(-3.5 * length((vUv * 2.0 - 1.0 - uCentre) * vec2(uRes.x / uRes.y, 1.0)) );
  float pupil = texture(uSrc, vUv).a;
  c = mix(mix(uVoid, uShadow, near * 0.45 * uGlow * (1.0 - near_)), uVoid * 0.35, pupil) + c * (1.0 - uVoid);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  uvec2 px = uvec2(gl_FragCoord.xy);
  uint t = uint(uTime * 24.0);
  float g = rnd(px, t) + rnd(px, t + 7u) - 1.0;
  float l = dot(c, vec3(.2126, .7152, .0722));
  c += g * uGrain * mix(0.45, 1.0, smoothstep(0.02, 0.3, l)) * (1.0 - 0.6 * l);
  o = vec4(c, 1.0);
}`;
