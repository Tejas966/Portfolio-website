import { config, hexToLinear } from '../config';
import { MAX_WORDS, type Box, type SceneState } from '../director';
import { accumulate, bloomDown, bloomUp, defocus, fullscreen, grade } from '../shaders/post';
import { eye } from '../shaders/eye';
import { FIELD_LAYERS, fieldMap, fields, irisMap, lidMap } from '../shaders/iris';
import { bake, createTarget, disposeTarget, draw, Program, type GL, type Target } from './gl';
import { Matter } from './matter';
import type { Rung, Tier } from '../quality';

const BLOOM_LEVELS = 6;

const NO_WARP: [number, number, number, number] = [0, 0, 0, 0];

/** Fills the shader's fixed list with boxes far outside the picture. */
const padded = (words: readonly Box[]) => [...words, ...Array<Box>(MAX_WORDS - words.length).fill([99, 99, 99, 99])];

/** Low-discrepancy jitter: consecutive frames fill the pixel and the lens evenly. */
const halton = (i: number, base: number) => { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; };

export class Renderer {
  private readonly eye: Program;
  private readonly accumulate: Program;
  private readonly down: Program;
  private readonly up: Program;
  private readonly defocus: Program;
  private readonly grade: Program;
  private readonly field: Program;
  private readonly iris: Program;
  private readonly lids: Program;
  private readonly programs: Program[];
  private maps?: WebGLTexture[];
  private stages: Generator<void, void> | null = null;
  private fence: WebGLSync | null = null;
  private readonly vao: WebGLVertexArrayObject;
  private raw!: Target;
  private lit!: Target;
  matter: Matter;
  private history!: [Target, Target];
  private bloom: Target[] = [];
  private samples = 0;
  private last?: SceneState;
  private step = 1;

  constructor(private readonly gl: GL, tier: Tier) {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('No float render targets');
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.eye = new Program(gl, fullscreen, eye);
    this.accumulate = new Program(gl, fullscreen, accumulate);
    this.down = new Program(gl, fullscreen, bloomDown);
    this.up = new Program(gl, fullscreen, bloomUp);
    this.defocus = new Program(gl, fullscreen, defocus);
    this.grade = new Program(gl, fullscreen, grade);
    this.field = new Program(gl, fullscreen, fieldMap);
    this.iris = new Program(gl, fullscreen, irisMap);
    this.lids = new Program(gl, fullscreen, lidMap);
    this.programs = [this.eye, this.accumulate, this.down, this.up, this.defocus, this.grade];
    this.matter = new Matter(gl, tier);
  }

  resize(width: number, height: number) {
    if (this.raw?.width === width && this.raw.height === height) return;
    const { gl } = this, before = this.history?.[0];
    this.freeTargets(before);
    this.raw = createTarget(this.gl, width, height);
    this.lit = createTarget(this.gl, width, height);
    this.history = [createTarget(this.gl, width, height), createTarget(this.gl, width, height)];
    for (let i = 0, w = width, h = height; i < BLOOM_LEVELS; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      this.bloom.push(createTarget(this.gl, w, h));
    }
    this.samples = 0;
    if (!before) return;
    // Carry the finished picture over, so a change of resolution doesn't start again from noise.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, before.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.history[0].fbo);
    gl.blitFramebuffer(0, 0, before.width, before.height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    disposeTarget(gl, before);
    this.samples = 8;
  }

  /**
   * Gets ready a little at a time; true once the scene can be drawn. A driver finishes translating a shader the first
   * time it is used, and any question asked meanwhile would freeze the page until it is done. So each stage is
   * followed by a fence, and nothing more is sent, or asked, until the GPU has passed it.
   */
  prepare(): boolean {
    if (this.maps) return true;
    const { gl } = this;
    if (this.fence) {
      if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
      gl.deleteSync(this.fence);
      this.fence = null;
    }
    const all = [...this.programs, this.field, this.iris, this.lids, ...this.matter.programs];
    if (!this.stages) {
      if (!all.every((p) => p.ready)) return false;
      this.stages = this.setUp(all);
    }
    if (this.stages.next().done) return true;
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    return false;
  }

  private *setUp(all: Program[]): Generator<void, void> {
    const { gl } = this, { palette, iris, lids } = config;
    let layers: WebGLTexture[] = [], made: WebGLTexture[] = [];
    const once = (p: Program, width: number, height: number, outputs: number, wrap: number, inputs?: WebGLTexture[]) => {
      p.use().f('uEmber', ...hexToLinear(palette.ember)).f('uBrass', ...hexToLinear(palette.brass))
        .f('uIce', ...hexToLinear(palette.ice)).f('uTeal', ...hexToLinear(palette.teal));
      made.push(...bake(gl, p, width, height, outputs, wrap, inputs));
    };
    try {
      all.forEach((p) => p.check());
      layers = this.drawFields();
      yield;
      once(this.iris, iris.mapWidth, iris.mapHeight, 2, gl.REPEAT, layers);
      yield;
      once(this.lids, lids.mapSize, lids.mapSize, 1, gl.CLAMP_TO_EDGE);
      yield;
      this.matter.reset();
      this.matter.rehearse();
      yield;
      this.matter.reset();
      this.maps = made;
      made = [];
    } finally {
      // Runs at the end, and also when the page is left half-way through.
      [...layers, ...made].forEach((t) => gl.deleteTexture(t));
      [this.field, this.iris, this.lids].forEach((p) => p.dispose());
    }
  }

  /** The noise behind the iris, one small draw per field, four fields to a texture. Thrown away once the iris is drawn. */
  private drawFields(): WebGLTexture[] {
    const { gl } = this, { mapWidth, mapHeight } = config.iris;
    const blank = gl.createTexture()!, fbo = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, blank);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    const layers = Array.from({ length: FIELD_LAYERS }, () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, mapWidth, mapHeight);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    });
    gl.disable(gl.BLEND);
    gl.viewport(0, 0, mapWidth, mapHeight);
    this.field.use();
    for (const { layer, channel, stream, warp = NO_WARP, wind = 0, still } of fields) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layers[layer], 0);
      gl.colorMask(channel === 0, channel === 1, channel === 2, channel === 3);
      this.field.tex('uWarp', 0, layer ? layers[0] : blank).v4('uStream', ...stream).v4('uBend', ...warp).f('uWind', wind).f('uCurl', still ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.colorMask(true, true, true, true);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(blank);
    return layers;
  }

  setQuality({ tier, step }: Pick<Rung, 'tier' | 'step'>) { this.step = step; this.matter.setTier(tier); }

  /** Forgets the running average, so that frames of a frozen moment add up to one clean picture. */
  settle() { this.samples = 0; }

  /**
   * Renders one frame and moves matter on by `dt`. The ray-marched part gathers jittered samples over time:
   * a plain average while nothing moves, a running one while it does.
   */
  render(state: SceneState, time: number, dt: number) {
    if (!this.prepare() || !this.maps) return;
    const { gl } = this;
    const { width, height } = this.raw;
    const { camera } = state;
    // While the picture holds still, frames average. As it moves, old ones are forgotten just fast enough.
    const moved = this.last ? this.motion(this.last, state, width) : Infinity;
    this.last = state;
    if (moved > 40) this.samples = 0;
    const n = ++this.samples;
    const floor = dt > 0 || moved > 0 ? 1 - (1 - config.temporalBlend) * Math.exp(-moved * 0.55) : 0;
    const aspect = width / height;
    const { palette, grade: g } = config;

    gl.disable(gl.BLEND);
    this.eye.use()
      .tex('uWarm', 0, this.maps[0]).tex('uRest', 1, this.maps[1]).tex('uLids', 2, this.maps[2])
      .f('uRes', width, height)
      .f('uJitter', halton(n, 2) - 0.5, halton(n, 3) - 0.5)
      .f('uLens', halton(n, 5), halton(n, 7))
      .f('uCam', ...camera.position).f('uRight', ...camera.right).f('uUp', ...camera.up).f('uForward', ...camera.forward)
      .f('uTan', camera.tanHalfFov * aspect, camera.tanHalfFov)
      .f('uDistance', camera.distance)
      .f('uShift', ...state.shift)
      .f('uOpen', state.open).f('uLidMix', state.lids).f('uIris', state.iris).f('uCold', state.cold).f('uEye', state.eye).f('uMass', state.mass)
      .f('uTime', time).f('uStep', this.step)
      .f('uEmber', ...hexToLinear(palette.ember)).f('uBrass', ...hexToLinear(palette.brass))
      .f('uIce', ...hexToLinear(palette.ice)).f('uTeal', ...hexToLinear(palette.teal));
    draw(gl, this.raw);

    const [prev, next] = this.history;
    this.accumulate.use().tex('uPrev', 0, prev.tex).tex('uNow', 1, this.raw.tex).f('uBlend', Math.max(1 / n, floor));
    draw(gl, next);
    this.history = [next, prev];

    const unit = height / (2 * camera.tanHalfFov * camera.distance);
    const radius = Math.min(state.aperture * 0.11 * Math.abs(state.focus) * unit, height * 0.09);
    if (radius > 1.6 && state.eye > 0.002) {
      // Focus is elsewhere: throw the eye soft. The first bloom levels are free until later, so they hold the copies.
      this.shrink(next, this.bloom[0], false);
      this.shrink(this.bloom[0], this.bloom[1], false);
      this.defocus.use().tex('uSharp', 0, next.tex).tex('uHalf', 1, this.bloom[0].tex).tex('uQuarter', 2, this.bloom[1].tex)
        .f('uRes', width, height).f('uRadius', radius);
      draw(gl, this.lit);
    } else {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, next.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.lit.fbo);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    this.matter.advance(dt, state);
    this.matter.draw(this.lit, state);

    this.bloom.forEach((level, i) => this.shrink(i ? this.bloom[i - 1] : this.lit, level, i === 0));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.up.use();
    for (let i = this.bloom.length - 1; i > 0; i--) {
      this.up.tex('uSrc', 0, this.bloom[i].tex).f('uTexel', 1 / this.bloom[i].width, 1 / this.bloom[i].height);
      draw(gl, this.bloom[i - 1]);
    }
    gl.disable(gl.BLEND);

    this.grade.use()
      .tex('uSrc', 0, this.lit.tex).tex('uBloom', 1, this.bloom[0].tex)
      .f('uRes', width, height).f('uExposure', state.exposure).f('uBloomMix', g.bloom / BLOOM_LEVELS)
      .f('uVignette', g.vignette).f('uAberration', g.aberration).f('uGrain', g.grain).f('uTime', time)
      .f('uCentre', ...state.shift).f('uGlow', state.eye * state.iris)
      .boxes('uWords', padded(state.words)).f('uCap', config.wordCap)
      .f('uVoid', ...hexToLinear(palette.void)).f('uShadow', ...hexToLinear(palette.shadow));
    draw(gl, null);
  }

  private shrink(from: Target, to: Target, tame: boolean) {
    this.down.use().tex('uSrc', 0, from.tex).f('uTexel', 1 / from.width, 1 / from.height).f('uFirst', tame ? 1 : 0);
    draw(this.gl, to);
  }

  /** Roughly how many pixels the picture shifted since the last frame. */
  private motion(a: SceneState, b: SceneState, width: number): number {
    const p = a.camera.position, q = b.camera.position;
    const turn = Math.hypot(...p.map((v, i) => v / a.camera.distance - q[i] / b.camera.distance)) * 9;
    const unit = width / (2 * b.camera.tanHalfFov * b.camera.distance);
    const zoom = Math.abs(Math.log((b.camera.tanHalfFov * b.camera.distance) / (a.camera.tanHalfFov * a.camera.distance))) * 9;
    const slide = Math.hypot(a.shift[0] - b.shift[0], a.shift[1] - b.shift[1]) * width * 0.5;
    const change = [a.open - b.open, a.iris - b.iris, a.cold - b.cold, a.eye - b.eye, a.lids - b.lids, a.mass - b.mass].reduce((s, v) => s + Math.abs(v), 0);
    return (turn + zoom) * unit + slide + change * 60;
  }

  private freeTargets(keep?: Target) {
    [this.raw, this.lit, ...(this.history ?? []), ...this.bloom].forEach((t) => t && t !== keep && disposeTarget(this.gl, t));
    this.bloom = [];
  }

  dispose() {
    if (this.stages) this.stages.return(); else [this.field, this.iris, this.lids].forEach((p) => p.dispose());
    if (this.fence) this.gl.deleteSync(this.fence);
    this.freeTargets();
    this.matter.dispose();
    this.maps?.forEach((t) => this.gl.deleteTexture(t));
    this.programs.forEach((p) => p.dispose());
    this.gl.deleteVertexArray(this.vao);
  }
}
