import { describe, expect, it } from 'vitest';
import { projects } from '../data/content';
import { config } from './config';
import { direct } from './director';
import { filmAt, FILM_END, STOP } from './director/film';
import { inMonogram, isFlagged, monogramDepth, monogramPoints, SURVEY_COUNT, SURVEY_FLAGGED, surveyPlace, surveyPoint } from './formations';

describe('MPLADS survey', () => {
  it.each(Object.entries(config.matter.tiers))('%s tier lights exactly 11,956 separate points', (_tier, side) => {
    const places = new Set<number>();
    for (let i = 0; i < side * side; i++) places.add(surveyPlace(surveyPoint(i)));
    expect(places.size).toBe(11956);
  });

  it('is the number the site states, with exactly 1,355 flagged', () => {
    const stated = projects.find((p) => p.slug === 'mplads-risk')!.evidence.find((e) => e.label === 'Projects scored')!.value;
    expect(Number(stated.replace(',', ''))).toBe(SURVEY_COUNT);
    expect(Array.from({ length: SURVEY_COUNT }, (_, i) => i).filter(isFlagged)).toHaveLength(SURVEY_FLAGGED);
  });
});

describe('TJ monogram', () => {
  const points = monogramPoints(4000), { sign } = config;
  /** Share of points that land inside the letters when the camera is `degrees` away from the true viewpoint. */
  const legible = (degrees: number) => {
    const a = (degrees * Math.PI) / 180;
    let inside = 0;
    for (let i = 0; i < 4000; i++) {
      const depth = sign.distance + (monogramDepth(i) - 0.5) * 2 * sign.depth, k = depth / sign.distance;
      // World position relative to the centre, with the true camera on +z.
      const x = points[i * 2] * sign.size * k, y = points[i * 2 + 1] * sign.size * k, z = sign.distance - depth;
      const cx = x * Math.cos(a) - z * Math.sin(a), cz = x * Math.sin(a) + z * Math.cos(a);
      const seen = sign.distance / (sign.distance - cz);
      if (inMonogram((cx * seen) / sign.size, (y * seen) / sign.size)) inside++;
    }
    return inside / 4000;
  };

  it('reads perfectly from one place', () => expect(legible(0)).toBeGreaterThan(0.99));

  it('is close to noise a few degrees to either side', () => {
    // The letters fill about 40% of their box, so 0.4 is what pure chance would score.
    [-6, 6].forEach((d) => expect(legible(d)).toBeLessThan(0.6));
    [-12, 12].forEach((d) => expect(legible(d)).toBeLessThan(0.48));
  });
});

describe('film', () => {
  const marks = [{ y: 100, film: 0 }, { y: 900, film: 1 }, { y: 1500, film: 2 }];

  it('follows the page, never running backwards', () => {
    expect(filmAt(marks, 0)).toBe(0);
    expect(filmAt(marks, 500)).toBe(0.5);
    expect(filmAt(marks, 9999)).toBe(2);
    const odd = [...marks, { y: 1400, film: 3 }];
    let last = -1;
    for (let y = 0; y < 2000; y += 7) { const f = filmAt(odd, y); expect(f).toBeGreaterThanOrEqual(last); last = f; }
  });

  const at = (stop: number, width = 1920, height = 1080) => direct(stop / FILM_END, 60, { width, height });

  it('forms each shape only at its own moment', () => {
    expect(at(STOP.rings).forms).toMatchObject({ rings: 1, survey: 0, sign: 0, rest: 0 });
    expect(at(STOP.survey).forms).toMatchObject({ rings: 0, survey: 1, sign: 0, rest: 0 });
    expect(at(STOP.sign).forms).toMatchObject({ rings: 0, survey: 0, sign: 1, rest: 0 });
    expect(at(STOP.rest).forms).toMatchObject({ rings: 0, survey: 0, sign: 0, rest: 1 });
  });

  it('drops to about a quarter of the light where text leads', () => {
    [STOP.quiet, STOP.quiet2, STOP.quiet3].forEach((s) => expect(at(s).exposure / at(STOP.hero).exposure).toBeCloseTo(0.25, 1));
  });

  it('flies without cuts', () => {
    for (const [w, h] of [[1920, 1080], [390, 844]]) {
      let before = at(0, w, h);
      for (let f = 0.01; f <= FILM_END; f += 0.01) {
        const now = at(f, w, h), a = before.camera.position, b = now.camera.position;
        const turn = Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b))));
        expect(turn).toBeLessThan(0.06);
        expect(Math.abs(Math.log(now.camera.distance / before.camera.distance))).toBeLessThan(0.08);
        before = now;
      }
    }
  });

  it('opens the eye over the first seconds, and half closes it at the end', () => {
    expect(direct(0, 0, { width: 1920, height: 1080 }).open).toBeLessThan(0.05);
    expect(direct(0, 4, { width: 1920, height: 1080 }).open).toBe(1);
    expect(at(STOP.rest).open).toBeCloseTo(0.5, 1);
  });
});
