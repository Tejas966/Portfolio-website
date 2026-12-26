import { config } from '../config';
import { FILM_END, STOP } from './film';

export type Vec3 = [number, number, number];
export type Box = readonly [number, number, number, number];

/** As many text boxes as the shaders accept. */
export const MAX_WORDS = 16;

export interface Viewport {
  width: number;
  height: number;
  /** Where the page wants the hero's eye, in NDC (-1…1, y up). Comes from the real layout, so it follows text changes. */
  anchor?: readonly [number, number];
  /** Where the last ring belongs, when the page keeps a place for it. */
  rest?: readonly [number, number];
  /** Boxes of text the scene must leave dark: left, bottom, right, top in NDC. */
  words?: readonly Box[];
  /** Pointer position in NDC, already smoothed. */
  pointer?: readonly [number, number];
  /** The refused ember: 0–1 along its approach, and seconds since it was refused (negative before). */
  ember?: { approach: number; since: number };
  /** Hidden puzzle: how far the hold has got (0–1), and how visible the note is (0–1). */
  puzzle?: { hold: number; note: number };
}

export interface Camera { position: Vec3; right: Vec3; up: Vec3; forward: Vec3; tanHalfFov: number; distance: number }
export interface Forms { rings: number; survey: number; sign: number; rest: number; note: number }

export interface SceneState {
  camera: Camera;
  /** Principal point shift in NDC: moves the eye in frame without turning the camera. */
  shift: [number, number];
  /** 0 = lids closed, 1 = open. */
  open: number;
  /** How present each part is: lids, warm iris, cold orbits, free matter, the marched eye as a whole. */
  lids: number; iris: number; cold: number; dust: number; eye: number;
  /** Strength of gravity on light. */
  mass: number;
  aperture: number;
  /** Focal plane relative to the hole; negative is nearer the camera. */
  focus: number;
  exposure: number;
  forms: Forms;
  /** 0 while matter holds a shape or none, 1 half-way through a change of shape. */
  flight: number;
  words: readonly Box[];
  ember: { approach: number; since: number; light: number; target: Vec3 };
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
/** Zero speed and zero acceleration at both ends: the camera settles into every shot and leaves it gently. */
const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** A camera on a sphere around the hole, always aimed at it. */
export function orbit(elevation: number, azimuth: number, distance: number, tanHalfFov: number): Camera {
  const position: Vec3 = [
    distance * Math.cos(elevation) * Math.sin(azimuth), distance * Math.sin(elevation), distance * Math.cos(elevation) * Math.cos(azimuth),
  ];
  const forward = norm([-position[0], -position[1], -position[2]]);
  const right = norm(cross(forward, [0, 1, 0]));
  return { position, right, up: cross(right, forward), forward, tanHalfFov, distance };
}

/** The one viewpoint from which the monogram reads. */
export const signCamera = orbit(config.sign.elevation, config.sign.azimuth, config.sign.distance, 1);

type Shot = (typeof config.shots)[number];
type Amounts = Partial<Forms>;
const FORMS = ['rings', 'survey', 'sign', 'rest'] as const;
const stopOf = (s: Shot) => STOP[s.stop];
const amount = (s: Shot, key: keyof Forms) => (s as Amounts)[key] ?? 0;

/** Frames by width: the almond spans the same share of the screen, whatever its shape. */
const fov = (span: number, distance: number, aspect: number) => config.lids.halfWidth / (span * distance * aspect);

/** The point on the boundary where the ember is refused: whatever lies under `config.ember` in the veto shot. */
function strikePoint(aspect: number, tall: boolean): Vec3 {
  const shot = config.shots.find((s) => s.stop === 'veto')!, k = tall ? 1 : 0;
  const cam = orbit(shot.el, shot.az, shot.d, fov(shot.span[k], shot.d, aspect));
  const [x, y] = tall ? config.ember.tall : config.ember.wide;
  const tx = (x - shot.shift[k][0]) * cam.tanHalfFov * aspect, ty = (y - shot.shift[k][1]) * cam.tanHalfFov;
  const dir = norm([0, 1, 2].map((i) => cam.forward[i] + cam.right[i] * tx + cam.up[i] * ty) as Vec3);
  const b = dot(cam.position, dir), c = dot(cam.position, cam.position) - config.matter.shell ** 2, disc = b * b - c;
  const t = disc > 0 ? -b - Math.sqrt(disc) : -b;
  const p = [0, 1, 2].map((i) => cam.position[i] + dir[i] * t) as Vec3, r = Math.hypot(...p) / config.matter.shell;
  return [p[0] / r, p[1] / r, p[2] / r];
}

/** Pure: the same inputs always give the same frame. `progress` is the film position, 0–1; `time` is seconds on stage. */
export function direct(progress: number, time: number, viewport: Viewport): SceneState {
  const { shots, opening } = config;
  const aspect = viewport.width / viewport.height, tall = aspect < 1, k = tall ? 1 : 0;
  const film = clamp(progress) * FILM_END;
  let i = 0;
  while (i < shots.length - 2 && film >= stopOf(shots[i + 1])) i++;
  const a = shots[i], b = shots[i + 1], raw = clamp((film - stopOf(a)) / (stopOf(b) - stopOf(a))), t = ease(raw);
  const between = (key: 'el' | 'az' | 'open' | 'lids' | 'iris' | 'cold' | 'dust' | 'eye' | 'mass' | 'aperture' | 'focus' | 'exposure') => mix(a[key], b[key], t);
  const geometric = (x: number, y: number) => Math.exp(mix(Math.log(x), Math.log(y), t));
  const form = (key: keyof Forms) => mix(amount(a, key), amount(b, key), t);

  const hero = 1 - clamp(film), [px, py] = viewport.pointer ?? [0, 0];
  const wake = clamp(time / opening), opened = ease(wake);
  const { hold = 0, note = 0 } = viewport.puzzle ?? {};
  const distance = geometric(a.d, b.d);
  // Always a slight drift, like a held breath. It fades where the monogram needs one exact viewpoint.
  const still = 1 - form('sign');
  const elevation = between('el') + (0.007 * Math.sin(time * 0.17 + 1) + 0.03 * py * hero) * still;
  const azimuth = between('az') + (0.011 * Math.sin(time * 0.21) - 0.045 * px * hero) * still;
  const place = (s: Shot): readonly [number, number] => (s.stop === 'hero' && viewport.anchor) || (s.stop === 'rest' && viewport.rest) || s.shift[k];
  const [from, to] = [place(a), place(b)];
  // Between two shots the lens opens and focus slips, then finds the next subject.
  const slip = Math.sin(Math.PI * raw) ** 2;

  return {
    camera: orbit(elevation, azimuth, distance, fov(geometric(a.span[k], b.span[k]), distance, aspect)),
    shift: [mix(from[0], to[0], t) + 0.006 * px * hero, mix(from[1], to[1], t) + 0.008 * py * hero],
    open: between('open') * opened,
    lids: between('lids'), iris: between('iris') * opened ** 2, cold: between('cold') * opened, dust: between('dust') * mix(0.35, 1, opened),
    eye: between('eye'),
    mass: between('mass') * (1 + 0.55 * ease(hold) + 0.25 * note),
    aperture: between('aperture') + 0.45 * slip,
    focus: between('focus') + 3 * slip,
    exposure: between('exposure') * mix(0.5, 1, opened),
    forms: { rings: form('rings'), survey: form('survey'), sign: form('sign'), rest: form('rest'), note },
    flight: slip * clamp(FORMS.reduce((sum, key) => sum + Math.abs(amount(a, key) - amount(b, key)), 0)),
    words: (viewport.words ?? []).slice(0, MAX_WORDS),
    ember: {
      approach: viewport.ember?.approach ?? 0,
      since: viewport.ember?.since ?? -1,
      light: clamp(1 - Math.abs(film - 1.15) / 0.85) ** 0.5,
      target: strikePoint(aspect, tall),
    },
  };
}
