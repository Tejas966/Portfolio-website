// Every artistic number for "The Invariant" lives here. Lengths are in Schwarzschild radii (r_s = 1).

export const config = {
  palette: {
    void: '#0b0b0d',
    shadow: '#12131c',
    ember: '#ff7a3d',
    brass: '#e8b45a',
    ice: '#d6efff',
    teal: '#1f8a8c',
    /** Only ever a veto. */
    veto: '#ff2e4d',
  },

  /** Ray march. The step grows with distance from the hole: small where space bends, large where it doesn't. */
  ray: {
    stepScale: 0.075,
    minStep: 0.035,
    /** Extra refinement near the photon sphere, where the thinnest ring forms. */
    nearScale: 0.55,
    /** Rays are only integrated inside this radius; outside it they travel straight. */
    farRadius: 20,
    maxSteps: 170,
  },

  /** The iris: an accretion disc from just outside the innermost stable orbit to its dark limbal edge. */
  iris: {
    inner: 3.35,
    /** Where cold, settled matter gives way to warm streams (the collarette of the eye). */
    collarette: 4.55,
    limbus: 8.8,
    outer: 17,
    /** Baked polar map: innermost radius and size. */
    mapInner: 1.4,
    mapWidth: 4096,
    mapHeight: 1024,
    /** Doppler beaming exponent. 3 is physical; lower keeps both sides of the iris readable. */
    beaming: 3,
  },

  /** The almond aperture: foreground dust, lit only along its edge. */
  lids: { halfWidth: 14.5, upper: 6.1, lower: 5.7, tilt: -0.1, mapHalfWidth: 17, mapHalfHeight: 13, mapSize: 1024 },

  /** Particles. Each is one half of a debit/credit pair (ledger.ts). Times are in seconds. */
  matter: {
    /** Side of the square state texture, so the count is side². */
    tiers: { low: 246, high: 708, ultra: 1414 },
    vetoRate: 0.03,
    /** Radius of the sphere where the rules are applied, just outside the iris. */
    shell: 10.4,
    spawnRadius: 20,
    /** Gravity strength: sets how fast orbits turn. One turn at the collarette takes about 25 s. */
    gm: 2.6,
    inflow: 0.5,
    checkTime: 0.9,
    vetoSpeed: 7.5,
    ashTime: 3.2,
    lifetime: 34,
    settledAtStart: 0.45,
    /** Spring rate of the capture onto an orbit (1/s). */
    capture: 0.95,
    /** Share of vetoes that burn crimson, times the particle count: keeps a few dozen in view on every tier. */
    sparks: 15000,
    rippleRadius: 2.2,
    ripples: 16000,
    /** Brightness at 100,000 particles. It falls as count^-0.8, so the look doesn't change with quality. */
    gain: 0.56,
    rippleGain: 0.030,
    /** Light left over directly behind a word. */
    behindWords: 0.14,
  },

  hero: {
    distance: 62,
    elevation: 0.86,
    azimuth: 0.35,
    fovY: 0.52,
    /** Fallback eye centre when the page gives no anchor (NDC, wide and tall screens). */
    anchorWide: [0.5, 0.1] as const,
    anchorTall: [0, 0.52] as const,
    /** Lid-to-lid width as a fraction of the viewport width. */
    spanWide: 0.5,
    spanTall: 0.96,
  },

  lens: { aperture: 0.16 },

  /** Weight of a new ray-marched frame while things move: lower is smoother, higher is more responsive. */
  temporalBlend: 0.12,

  grade: { exposure: 1, bloom: 0.055, vignette: 0.42, aberration: 0.0016, grain: 0.02 },
} as const;

export const hexToLinear = (hex: string): [number, number, number] => {
  const c = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [c(1), c(3), c(5)];
};
