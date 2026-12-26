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

  /** Lens radius sampled inside the ray march. Only a trace of softness: real defocus is a separate pass. */
  lensJitter: 0.1,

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
    sparks: 11000,
    rippleRadius: 2.2,
    ripples: 16000,
    /** Average drawn size budget in pixels: bigger blur discs are thinned out to stay inside it. */
    fillSize: 5,
    /** Brightness at 100,000 particles. It falls as count^-0.8, so the look doesn't change with quality. */
    gain: 0.56,
    rippleGain: 0.030,
  },

  /** Formations. Rings are statements: rows of slots, some left empty because the data is missing. */
  rings: { count: 8, first: 5.5, gap: 1.02, rise: 0.36, slots: 14, slotsPerRing: 5, empty: 0.12, light: 0.30 },
  survey: { inner: 3.9, outer: 13.2, light: 0.62, flagged: 1.9 },
  /** The monogram: letter height, and how far its points scatter along the rays of its one true viewpoint. */
  sign: { distance: 60, azimuth: 1.9, elevation: 0.34, size: 9, depth: 38, light: 0.30 },
  rest: { radius: 6.1, orbit: 7.3, light: 0.35 },
  note: { text: 'Σ debits − Σ credits = 0', radius: 7.6, light: 0.42, holdSeconds: 3, showSeconds: 5 },
  /** Spring rate of matter flying into a shape (1/s). Each particle varies around it, so they arrive as a flock. */
  shapeRate: 2.5,
  /** How much light matter loses half-way between two shapes. The shapes are the picture, not the traffic. */
  flightDim: 0.72,

  /** The one large ember refused in Chapter I: where it strikes, in NDC of the veto shot. */
  ember: { wide: [-0.46, 0.04], tall: [0.02, -0.34], fragments: 220 },

  /** Seconds the eye takes to open on arrival. */
  opening: 2.6,

  /**
   * The film. Angles in radians, distances in r_s. `span` is the lid-to-lid width as a share of the screen
   * width; `shift` is where the hole sits in NDC. Both come as [wide, tall]. Light values are multipliers.
   */
  shots: [
    { stop: 'hero', el: 0.86, az: 0.35, d: 62, span: [0.5, 0.96], shift: [[0.5, 0.1], [0, 0.52]], open: 1, lids: 1, iris: 1, cold: 1, dust: 1, eye: 1, mass: 1, aperture: 0.16, focus: -2, exposure: 1 },
    { stop: 'veto', el: 0.46, az: 0.95, d: 23, span: [1.15, 2.0], shift: [[0.52, 0.06], [0.1, 0.34]], open: 1, lids: 0.8, iris: 0.62, cold: 0.6, dust: 0.85, eye: 1, mass: 1, aperture: 0.55, focus: -8.6, exposure: 1 },
    { stop: 'vetoText', el: 0.48, az: 1.05, d: 25, span: [1.05, 1.8], shift: [[0.6, 0.1], [0.1, 0.4]], open: 1, lids: 0.8, iris: 0.45, cold: 0.5, dust: 0.6, eye: 0.8, mass: 1, aperture: 0.55, focus: -8.6, exposure: 0.6 },
    { stop: 'rings', el: 0.61, az: 1.5, d: 46, span: [0.86, 1.45], shift: [[0, -0.04], [0, 0.02]], open: 1, lids: 0, iris: 0.05, cold: 0.45, dust: 0.10, eye: 1, mass: 1, aperture: 0.16, focus: -6, exposure: 1, rings: 1 },
    { stop: 'ringsText', el: 0.55, az: 1.66, d: 42, span: [1.05, 1.7], shift: [[0.12, -0.04], [0, 0.1]], open: 1, lids: 0, iris: 0.05, cold: 0.4, dust: 0.08, eye: 0.7, mass: 1, aperture: 0.34, focus: -10, exposure: 0.6, rings: 1 },
    { stop: 'survey', el: 1.36, az: 1.7, d: 74, span: [0.84, 1.12], shift: [[0, 0], [0, 0]], open: 1, lids: 0, iris: 0, cold: 0.12, dust: 0, eye: 1, mass: 1, aperture: 0.05, focus: 0, exposure: 1, survey: 1 },
    { stop: 'surveyText', el: 1.28, az: 1.78, d: 70, span: [0.9, 1.2], shift: [[0.1, 0], [0, 0.1]], open: 1, lids: 0, iris: 0, cold: 0.12, dust: 0, eye: 0.7, mass: 1, aperture: 0.05, focus: 0, exposure: 0.55, survey: 1 },
    { stop: 'quiet', el: 0.7, az: 1.8, d: 120, span: [0.24, 0.42], shift: [[0.88, -0.74], [0.82, -0.86]], open: 0.9, lids: 1, iris: 1, cold: 1, dust: 0.7, eye: 1, mass: 1, aperture: 0.6, focus: -14, exposure: 0.25 },
    { stop: 'sign', el: 0.34, az: 1.9, d: 60, span: [1.0, 1.9], shift: [[0, 0], [0, 0]], open: 1, lids: 0, iris: 0, cold: 0, dust: 0, eye: 0, mass: 0, aperture: 0, focus: 0, exposure: 1, sign: 1 },
    { stop: 'signText', el: 0.52, az: 2.3, d: 64, span: [0.8, 1.5], shift: [[0.2, 0.1], [0, 0.2]], open: 1, lids: 0.4, iris: 0.2, cold: 0.2, dust: 0.5, eye: 0.5, mass: 0.6, aperture: 0.5, focus: 6, exposure: 0.32, sign: 0.35 },
    { stop: 'quiet2', el: 0.75, az: 2.5, d: 120, span: [0.22, 0.4], shift: [[0.84, 0.56], [0.74, 0.66]], open: 0.9, lids: 1, iris: 1, cold: 1, dust: 0.7, eye: 1, mass: 1, aperture: 0.6, focus: -14, exposure: 0.25 },
    { stop: 'quiet3', el: 0.72, az: 2.62, d: 120, span: [0.24, 0.42], shift: [[0.82, 0.3], [0.74, 0.5]], open: 0.8, lids: 1, iris: 1, cold: 1, dust: 0.7, eye: 1, mass: 1, aperture: 0.6, focus: -14, exposure: 0.25 },
    { stop: 'rest', el: 0.5, az: 2.8, d: 56, span: [0.62, 0.9], shift: [[0.44, 0.02], [0, -0.62]], open: 0.5, lids: 1, iris: 0.16, cold: 0.1, dust: 0, eye: 1, mass: 1, aperture: 0.1, focus: -2, exposure: 0.95, rest: 1 },
  ],

  /** How the scene fits itself to a device (quality.ts). Times are milliseconds unless they say otherwise. */
  quality: {
    /** Lowest first. Going down gives up resolution, then ray steps, then particles. */
    ladder: [
      { tier: 'low', scale: 0.5, step: 1.6, climb: 9 },
      { tier: 'low', scale: 0.7, step: 1.6, climb: 9 },
      { tier: 'low', scale: 0.7, step: 1, climb: 8 },
      { tier: 'low', scale: 1, step: 1, climb: 7 },
      { tier: 'high', scale: 0.75, step: 1.6, climb: 9 },
      { tier: 'high', scale: 0.75, step: 1, climb: 8 },
      { tier: 'high', scale: 1, step: 1, climb: 4 },
      { tier: 'ultra', scale: 1, step: 1, climb: 0 },
    ],
    /** Highest pixel ratio drawn at full scale. */
    maxRatio: 1.5,
    /** Frame times are averaged over this long. */
    window: 700,
    /** A pause longer than this is a sleeping tab, not a slow frame. */
    gap: 1000,
    /** Longest acceptable average frame: 60 fps with a little slack, and what the low tier may take. */
    fullFrame: 20, lowFrame: 28,
    /** Without a GPU timer, frames must be this quick before asking for more. */
    smooth: 17.8,
    /** Slower than this on the lowest rung, for `patience` seconds, and the scene becomes a still. */
    lastResort: 35, patience: 3,
    /** Seconds of headroom before climbing, and before trying a rung again that proved too heavy. */
    sure: 0.6, unsure: 2.5, retry: 45,
    /** Seconds in which particles join or leave when their number changes. */
    fade: 2.4,
  },

  /** Weight of a new ray-marched frame while things move: lower is smoother, higher is more responsive. */
  temporalBlend: 0.12,

  /** Brightest linear light allowed behind a word. Keeps the site's dimmest text above 4.5:1 whatever passes. */
  wordCap: 0.022,
  /** How far around the words that hold fades out, as a share of half the screen's height. */
  wordFade: 0.34,

  grade: { exposure: 1, bloom: 0.055, vignette: 0.42, aberration: 0.0016, grain: 0.02 },
} as const;

export const hexToLinear = (hex: string): [number, number, number] => {
  const c = (i: number) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return [c(1), c(3), c(5)];
};
