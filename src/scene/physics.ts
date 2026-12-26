import { config } from './config';

/** Critical impact parameter of a Schwarzschild hole with r_s = 1: 3√3 / 2. */
export const CRITICAL_IMPACT = (3 * Math.sqrt(3)) / 2;

/**
 * CPU twin of the light bending in shaders/eye.ts: d²x/dλ² = -1.5 h² x / r⁵, same integrator, same step rule.
 * Returns true if a ray arriving from far away with impact parameter `b` falls into the hole.
 */
export function isCaptured(b: number, stepScale: number = config.ray.stepScale, maxSteps = 4000): boolean {
  const far = config.ray.farRadius;
  let x = -Math.sqrt(far * far - b * b), y = b, vx = 1, vy = 0;
  const h2 = (x * vy - y * vx) ** 2;
  const acc = (px: number, py: number) => { const r2 = px * px + py * py; return (-1.5 * h2) / (r2 * r2 * Math.sqrt(r2)); };
  for (let i = 0; i < maxSteps; i++) {
    const r = Math.hypot(x, y);
    if (r < 1) return true;
    if (r > far * 1.01 && x * vx + y * vy > 0) return false;
    const k = Math.min(1, Math.max(0, (r - 2) / 3));
    const near = config.ray.nearScale + (1 - config.ray.nearScale) * k * k * (3 - 2 * k);
    const dt = Math.max(config.ray.minStep, stepScale * r * near);
    let a = acc(x, y);
    vx += a * x * dt * 0.5; vy += a * y * dt * 0.5;
    x += vx * dt; y += vy * dt;
    a = acc(x, y);
    vx += a * x * dt * 0.5; vy += a * y * dt * 0.5;
  }
  return true; // still circling the photon sphere
}

/** Bisects for the impact parameter that separates captured rays from escaping ones. */
export function captureThreshold(stepScale?: number): number {
  let lo = 1.5, hi = 4;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (isCaptured(mid, stepScale)) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
