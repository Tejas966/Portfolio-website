import { config } from '../config';

export type Vec3 = [number, number, number];

export type Box = readonly [number, number, number, number];

/** As many text boxes as the shaders accept. */
export const MAX_WORDS = 12;

export interface Viewport {
  width: number;
  height: number;
  /** Where the page wants the eye, in NDC (-1…1, y up). Comes from the real layout, so it follows text changes. */
  anchor?: readonly [number, number];
  /** Boxes of text the scene must leave dark: left, bottom, right, top in NDC. */
  words?: readonly Box[];
}

export interface SceneState {
  camera: { position: Vec3; right: Vec3; up: Vec3; forward: Vec3; tanHalfFov: number; distance: number };
  /** Principal point shift in NDC: moves the eye in frame without turning the camera. */
  shift: [number, number];
  /** 0 = lids closed, 1 = open. */
  open: number;
  aperture: number;
  exposure: number;
  words: readonly Box[];
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };

/**
 * Pure: the same inputs always give the same frame. Phase 1 holds the hero shot at every progress;
 * the other six shots arrive in Phase 3.
 */
export function direct(_progress: number, _time: number, viewport: Viewport): SceneState {
  const { hero, lids, lens, grade } = config;
  const aspect = viewport.width / viewport.height;
  const tall = aspect < 1;
  const [az, el, d] = [hero.azimuth, hero.elevation, hero.distance];
  const position: Vec3 = [d * Math.cos(el) * Math.sin(az), d * Math.sin(el), d * Math.cos(el) * Math.cos(az)];
  const forward = norm([-position[0], -position[1], -position[2]]);
  const right = norm(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  // Frame by width: the almond always spans the same share of the screen, whatever its shape.
  const span = tall ? hero.spanTall : hero.spanWide;
  const tanHalfFov = (2 * lids.halfWidth) / span / (2 * d * aspect);
  const anchor = viewport.anchor ?? (tall ? hero.anchorTall : hero.anchorWide);
  return {
    camera: { position, right, up, forward, tanHalfFov, distance: d },
    shift: [anchor[0], anchor[1]],
    open: 1,
    aperture: lens.aperture,
    exposure: grade.exposure,
    words: (viewport.words ?? []).slice(0, MAX_WORDS),
  };
}
