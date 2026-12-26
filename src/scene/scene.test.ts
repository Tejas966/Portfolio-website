import { describe, expect, it } from 'vitest';
import { config } from './config';
import { direct, MAX_WORDS } from './director';
import { captureThreshold, CRITICAL_IMPACT, isCaptured } from './physics';

describe('light bending', () => {
  it('captures rays below 3√3/2 and lets the rest escape, within 2%', () => {
    expect(CRITICAL_IMPACT).toBeCloseTo(2.598, 3);
    expect(Math.abs(captureThreshold() / CRITICAL_IMPACT - 1)).toBeLessThan(0.02);
  });

  it('still separates the two within the step budget the shader has', () => {
    expect(isCaptured(CRITICAL_IMPACT * 0.98, config.ray.stepScale, config.ray.maxSteps)).toBe(true);
    expect(isCaptured(CRITICAL_IMPACT * 1.02, config.ray.stepScale, config.ray.maxSteps)).toBe(false);
  });
});

describe('director', () => {
  const wide = { width: 1920, height: 1080 }, tall = { width: 390, height: 844 };

  it('is pure', () => expect(direct(0.3, 2, wide)).toEqual(direct(0.3, 2, wide)));

  it('returns an orthonormal camera aimed at the hole', () => {
    const { position, right, up, forward, distance } = direct(0, 0, wide).camera;
    const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
    [right, up, forward].forEach((v) => expect(dot(v, v)).toBeCloseTo(1, 9));
    [dot(right, up), dot(right, forward), dot(up, forward)].forEach((v) => expect(v).toBeCloseTo(0, 9));
    expect(dot(position, forward)).toBeCloseTo(-distance, 9);
  });

  it('keeps the eye beside the headline on wide screens and above it on tall ones', () => {
    expect(direct(0, 0, wide).shift[0]).toBeGreaterThan(0.3);
    expect(direct(0, 0, tall).shift).toEqual([...config.shots[0].shift[1]]);
  });

  it('passes on the text boxes it must keep dark, up to what the shader holds', () => {
    const box = [-1, 0, 0, 1] as const;
    expect(direct(0, 0, { ...wide, words: [box] }).words).toEqual([box]);
    expect(direct(0, 0, { ...wide, words: Array(20).fill(box) }).words).toHaveLength(MAX_WORDS);
  });

  it('puts the last ring where the page keeps room for it', () => {
    expect(direct(1, 0, { ...tall, rest: [0, -0.3] }).shift[1]).toBeCloseTo(-0.3, 9);
    expect(direct(1, 0, tall).shift[1]).toBeCloseTo(config.shots.at(-1)!.shift[1][1], 9);
  });

  it('dims matter only between shapes, never while one is held', () => {
    for (const film of [0, 1, 2, 2.5, 3, 5, 7]) expect(direct(film / 7, 9, wide).flight).toBeCloseTo(0, 6);
    for (const film of [2.75, 4.5]) expect(direct(film / 7, 9, wide).flight).toBeCloseTo(1, 6);
  });

  it('follows the page when it says where the eye belongs', () => {
    expect(direct(0, 0, { ...wide, anchor: [0.6, -0.1] }).shift).toEqual([0.6, -0.1]);
  });
});
