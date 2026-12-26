import { describe, expect, it } from 'vitest';
import { config } from './config';
import { captureThreshold, CRITICAL_IMPACT } from './physics';
import { Governor, range } from './quality';

const { ladder } = config.quality;
/** Runs a pretend device: `cost` gives the GPU milliseconds of a rung. Returns every rung visited, with its time. */
function run(g: Governor, seconds: number, cost: (rung: number) => number, timer = true) {
  const visited = [{ rung: g.rung, at: 0 }];
  let verdict = 'hold', t = 0;
  while (t < seconds * 1000 && verdict !== 'stop') {
    const gpu = cost(g.rung), interval = Math.max(16.7, gpu + 1);
    t += interval;
    verdict = g.sample(interval, timer ? gpu : null);
    if (verdict === 'change') visited.push({ rung: g.rung, at: t / 1000 });
  }
  return { visited, verdict, seconds: t / 1000 };
}
/** Work grows with pixels and rays, plus particles. */
const device = (speed: number) => (rung: number) => {
  const { tier, scale, step } = ladder[rung];
  return speed * (3 * scale * scale / step + config.matter.tiers[tier] ** 2 / 400_000);
};

describe('quality ladder', () => {
  it('gives up resolution first, then ray steps, then particles', () => {
    const order = (r: (typeof ladder)[number]) => [config.matter.tiers[r.tier], 1 / r.step, r.scale];
    for (let i = 1; i < ladder.length; i++) {
      const [lo, hi] = [order(ladder[i - 1]), order(ladder[i])], first = hi.findIndex((v, k) => v !== lo[k]);
      expect(hi[first]).toBeGreaterThan(lo[first]);
    }
  });

  it('keeps ray capture within 2% on the coarsest rung', () => {
    const step = Math.max(...ladder.map((r) => r.step));
    expect(Math.abs(captureThreshold(config.ray.stepScale * step) / CRITICAL_IMPACT - 1)).toBeLessThan(0.02);
  });
});

describe('governor', () => {
  it('climbs a fast machine to the top, one rung at a time', () => {
    const { visited } = run(new Governor(1), 30, device(0.5));
    expect(visited.map((v) => v.rung)).toEqual(ladder.map((_, i) => i).slice(1));
  });

  it('never changes twice within a second', () => {
    for (const speed of [0.5, 2, 5, 9, 14, 30]) {
      const { visited } = run(new Governor(3), 90, device(speed));
      for (let i = 2; i < visited.length; i++) expect(visited[i].at - visited[i - 1].at).toBeGreaterThan(1);
    }
  });

  it('settles instead of hunting between two rungs', () => {
    for (const speed of [2, 3, 4, 5, 6, 8, 11]) {
      const { visited, verdict } = run(new Governor(3), 240, device(speed));
      expect(verdict).not.toBe('stop');
      expect(visited.filter((v) => v.at > 120)).toHaveLength(0);
    }
  });

  it('stops within seconds when even the lowest rung is under 30 fps', () => {
    const { verdict, seconds } = run(new Governor(1), 60, () => 60);
    expect(verdict).toBe('stop');
    expect(seconds).toBeGreaterThan(config.quality.patience / 1);
    expect(seconds).toBeLessThan(9);
  });

  it('keeps a phone that is held at 30 fps to save power', () => {
    const g = new Governor(1);
    for (let i = 0; i < 3000; i++) expect(g.sample(33.3, null)).not.toBe('stop');
  });

  it('works without a GPU timer', () => {
    const { visited } = run(new Governor(1, 3), 20, device(0.5), false);
    expect(visited.at(-1)!.rung).toBe(3);
  });

  it('counts slow frames, and ignores a sleeping tab', () => {
    const slow = new Governor(5);
    let changed = false;
    for (let i = 0; i < 400; i++) changed ||= slow.sample(i % 4 ? 10 : 70, null) === 'change' && slow.rung < 5;
    expect(changed).toBe(true);
    const asleep = new Governor(5, 5);
    for (let i = 0; i < 20; i++) expect(asleep.sample(5000, null)).toBe('hold');
  });
});

describe('range', () => {
  it('starts in the low tier everywhere, and stays there on phones', () => {
    for (const d of [{ width: 390, touch: true }, { width: 1366, touch: false, memory: 16 }, { width: 2560, touch: false, memory: 16 }]) {
      expect(ladder[range(d).start].tier).toBe('low');
    }
    expect(ladder[range({ width: 390, touch: true }).top].tier).toBe('low');
    expect(ladder[range({ width: 1366, touch: false, memory: 16 }).top].tier).toBe('high');
    expect(ladder[range({ width: 1920, touch: false, memory: 16 }).top].tier).toBe('ultra');
    expect(ladder[range({ width: 1920, touch: false, memory: 4 }).top].tier).toBe('high');
  });
});
