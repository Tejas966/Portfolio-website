import { describe, expect, it } from 'vitest';
import { config } from './config';
import { amount, fate, pcg } from './ledger';

const { tiers, vetoRate } = config.matter;

describe('ledger', () => {
  it.each(Object.entries(tiers))('%s tier: debits and credits sum to exactly 0', (_tier, side) => {
    let debits = 0, credits = 0;
    for (let i = 0; i < side * side; i++) { const a = amount(i); if (a > 0) debits += a; else credits += a; }
    expect(Number.isSafeInteger(debits)).toBe(true);
    expect(debits).toBeGreaterThan(0);
    expect(debits + credits).toBe(0);
  });

  it('stays at 0 inside every fate, in every generation', () => {
    for (let generation = 0; generation < 6; generation++) {
      const sum = { accepted: 0, vetoed: 0 };
      for (let i = 0; i < 60_000; i++) sum[fate(i, generation, vetoRate)] += amount(i);
      expect(sum).toEqual({ accepted: 0, vetoed: 0 });
    }
  });

  it('vetoes about the configured share', () => {
    let vetoed = 0;
    for (let i = 0; i < 200_000; i += 2) if (fate(i, 0, vetoRate) === 'vetoed') vetoed++;
    expect(vetoed / 100_000).toBeCloseTo(vetoRate, 2);
  });

  it('hashes like the reference PCG', () => {
    expect(pcg(0)).toBe(129708002);
    expect(new Set(Array.from({ length: 1000 }, (_, i) => pcg(i))).size).toBe(1000);
  });
});
