// Shapes the matter can take. Shaders and tests read the same numbers from here.
import { pcg } from './ledger';

/** One light per project scored by MPLADS Risk Intelligence (src/data/content.ts), and how many it flags for a human. */
export const SURVEY_COUNT = 11956;
export const SURVEY_FLAGGED = 1355;

/** Any particle count of at least SURVEY_COUNT lights every point: particle i belongs to point i mod SURVEY_COUNT. */
export const surveyPoint = (index: number): number => index % SURVEY_COUNT;

/** Points are numbered flagged-first, then scattered over the field by a multiplication that visits every place once. */
export const SURVEY_STRIDE = 4093;
export const surveyPlace = (point: number): number => (point * SURVEY_STRIDE + 13) % SURVEY_COUNT;

export const isFlagged = (point: number): boolean => point < SURVEY_FLAGGED;

/** Texture side for baked point lists. */
export const LIST_SIDE = 128;

type Rect = [number, number, number, number];
const T: Rect[] = [[-0.64, 0.29, 0.04, 0.5], [-0.405, -0.5, -0.195, 0.29]];
const J_STEM: Rect = [0.43, -0.2, 0.64, 0.5];
const HOOK = { x: 0.335, y: -0.2, outer: 0.305, inner: 0.095 };

/** True inside the monogram. Letters are 1 unit tall, centred on the origin. */
export function inMonogram(x: number, y: number): boolean {
  const inside = ([l, b, r, t]: Rect) => x >= l && x <= r && y >= b && y <= t;
  const d = Math.hypot(x - HOOK.x, y - HOOK.y);
  return T.some(inside) || inside(J_STEM) || (y <= HOOK.y && d <= HOOK.outer && d >= HOOK.inner);
}

const unit = (i: number, salt: number) => pcg((i + pcg(salt)) >>> 0) / 4294967296;

/** Evenly scattered points inside TJ, as x, y pairs. */
export function monogramPoints(count = LIST_SIDE * LIST_SIDE): Float32Array {
  const out = new Float32Array(count * 2);
  for (let n = 0, i = 0; n < count; i++) {
    const x = unit(i, 21) * 1.3 - 0.65, y = unit(i, 22) * 1.02 - 0.51;
    if (inMonogram(x, y)) { out[n * 2] = x; out[n * 2 + 1] = y; n++; }
  }
  return out;
}

/** Where a monogram point sits along its ray from the one true viewpoint, 0–1. */
export const monogramDepth = (i: number): number => unit(i, 23);

/** Points that spell `text` along the near side of a ring of radius `radius` in the plane of the disc, as x, z pairs. */
export function notePoints(text: string, radius: number, count = LIST_SIDE * LIST_SIDE): Float32Array | null {
  const size = 1024, reach = radius * 1.25, canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d', { willReadFrequently: true });
  if (!c) return null;
  c.font = '700 70px "Geist Variable", system-ui, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const r = (radius / reach) * (size / 2), step = [...text].map((ch) => c.measureText(ch).width + 8);
  const total = step.reduce((a, b) => a + b, 0);
  let along = -total / 2;
  [...text].forEach((ch, i) => {
    const a = (along + step[i] / 2) / r;
    c.save();
    c.translate(size / 2 + Math.sin(a) * r, size / 2 + Math.cos(a) * r);
    c.rotate(-a);
    c.fillText(ch, 0, 0);
    c.restore();
    along += step[i];
  });
  const data = c.getImageData(0, 0, size, size).data, ink: number[] = [];
  for (let i = 0; i < size * size; i++) if (data[i * 4 + 3] > 128) ink.push(i);
  if (!ink.length) return null;
  const out = new Float32Array(count * 2);
  for (let n = 0; n < count; n++) {
    const at = ink[pcg(n + 77) % ink.length];
    out[n * 2] = (((at % size) + unit(n, 31)) / size - 0.5) * 2 * reach;
    out[n * 2 + 1] = ((Math.floor(at / size) + unit(n, 32)) / size - 0.5) * 2 * reach;
  }
  return out;
}
