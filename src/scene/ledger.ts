// The double entry behind every particle. Particles 2k and 2k + 1 are one transaction: a debit and its credit.
// shaders/matter.ts uses the same hash, so the CPU can prove what the GPU does.

const mul = Math.imul;

/** PCG hash on unsigned 32-bit integers; bit-for-bit the GLSL version. */
export function pcg(v: number): number {
  const s = (mul(v, 747796405) + 2891336453) >>> 0;
  const w = mul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return ((w >>> 22) ^ w) >>> 0;
}

/** Deterministic value in [0, 1) for a transaction, its generation (how often it has been reborn) and a purpose. */
export const roll = (pair: number, generation: number, salt: number): number =>
  pcg((pair + pcg((generation + pcg(salt)) >>> 0)) >>> 0) / 4294967296;

export const pairOf = (index: number): number => index >>> 1;

/** Signed whole amount carried by one particle. Its partner carries the exact opposite. */
export function amount(index: number): number {
  const size = 1 + (pcg((pairOf(index) + 0x9e37) >>> 0) % 9999);
  return index & 1 ? -size : size;
}

export type Fate = 'accepted' | 'vetoed';

/** Decided per transaction, never per particle: a debit can't be accepted while its credit is refused. */
export const fate = (index: number, generation: number, vetoRate: number): Fate =>
  roll(pairOf(index), generation, 1) < vetoRate ? 'vetoed' : 'accepted';
