import { config } from './config';

export type Tier = keyof typeof config.matter.tiers;

/** One rung of the quality ladder. */
export interface Rung {
  tier: Tier;
  /** Share of the full drawing resolution. */
  scale: number;
  /** Multiplier on the ray march's step: higher is coarser and cheaper. */
  step: number;
  /** GPU milliseconds under which the next rung up should still fit in a 60 fps frame. */
  climb: number;
}

export type Verdict = 'hold' | 'change' | 'stop';

/**
 * Decides how much the scene may cost, from nothing but frame times. It starts low and climbs. When frames run
 * long it gives up resolution first, then ray steps, then particles, because that is the order the ladder is in.
 * Its only clock is the sum of the frame times, so the same frames always lead to the same decisions.
 */
export class Governor {
  private frames = 0;
  private spent = 0;
  private gpu = 0;
  private timed = 0;
  /** Seconds since the last change, of clear headroom, and of failing on the lowest rung. */
  private settled = 0;
  private easy = 0;
  private failing = 0;
  private clock = 0;
  private readonly refused = new Map<number, { times: number; until: number }>();

  constructor(public rung: number, private readonly top: number = config.quality.ladder.length - 1) {}

  get now(): Rung { return config.quality.ladder[this.rung]; }

  /** Feed every frame: milliseconds since the last one, and the GPU's own time when it is known. */
  sample(interval: number, gpu: number | null): Verdict {
    const q = config.quality;
    // The tab slept or the laptop's lid closed. That says nothing about speed.
    if (interval > q.gap) { this.clear(); return 'hold'; }
    this.frames++;
    this.spent += interval; // slow frames count in full: an average that skips them hides exactly what matters
    if (gpu !== null) { this.gpu += gpu; this.timed++; }
    if (this.spent < q.window) return 'hold';

    const seconds = this.spent / 1000, frame = this.spent / this.frames, cost = this.timed ? this.gpu / this.timed : null;
    this.clear();
    this.clock += seconds;
    this.settled += seconds;
    // The first window after a change is paid for by the change itself.
    if (this.settled <= seconds) return 'hold';

    const { tier, climb } = this.now, limit = tier === 'low' ? q.lowFrame : q.fullFrame;
    if (frame > limit) {
      this.easy = 0;
      if (this.rung === 0) {
        this.failing = frame > q.lastResort ? this.failing + seconds : 0;
        return this.failing >= q.patience ? 'stop' : 'hold';
      }
      const refusal = this.refused.get(this.rung), times = (refusal?.times ?? 0) + 1;
      this.refused.set(this.rung, { times, until: times > 1 ? Infinity : this.clock + q.retry });
      this.move(frame > q.lastResort * 2 ? 0 : this.rung - 1);
      return 'change';
    }
    this.failing = 0;
    const room = cost === null ? frame < q.smooth : cost < climb && frame < q.fullFrame;
    this.easy = room ? this.easy + seconds : 0;
    const next = this.rung + 1;
    if (next > this.top || (this.refused.get(next)?.until ?? 0) > this.clock) return 'hold';
    // Certain when the GPU is nearly idle; otherwise wait a little longer before asking for more.
    if (this.easy < (cost !== null && cost < climb / 2 ? q.sure : q.unsure)) return 'hold';
    this.move(next);
    return 'change';
  }

  private move(rung: number) { this.rung = rung; this.settled = 0; this.easy = 0; this.failing = 0; }
  private clear() { this.frames = this.spent = this.gpu = this.timed = 0; }
}

/** Where to start and how far to climb. Small screens stop at 60,000 particles: more could not be seen there. */
export function range(device: { width: number; touch: boolean; memory?: number }): { start: number; top: number } {
  const { ladder } = config.quality, last = (tier: Tier) => ladder.map((r) => r.tier).lastIndexOf(tier);
  if (device.width < 700) return { start: 1, top: last('low') };
  const roomy = device.width >= 1600 && !device.touch && (device.memory ?? 0) >= 8;
  return { start: device.touch ? 1 : last('low'), top: last(roomy ? 'ultra' : 'high') };
}
