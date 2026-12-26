import { config, hexToLinear } from '../config';
import type { SceneState } from '../director';
import { accumulate, bloomDown, bloomUp, fullscreen, grade } from '../shaders/post';
import { eye } from '../shaders/eye';
import { irisMap, lidMap } from '../shaders/iris';
import { bake, createTarget, disposeTarget, draw, Program, type GL, type Target } from './gl';
import { Matter, type Tier } from './matter';

const BLOOM_LEVELS = 6;

/** Low-discrepancy jitter: consecutive frames fill the pixel and the lens evenly. */
const halton = (i: number, base: number) => { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; };

export class Renderer {
  private readonly eye: Program;
  private readonly accumulate: Program;
  private readonly down: Program;
  private readonly up: Program;
  private readonly grade: Program;
  private readonly iris: Program;
  private readonly lids: Program;
  private readonly programs: Program[];
  private maps?: WebGLTexture[];
  private readonly vao: WebGLVertexArrayObject;
  private raw!: Target;
  private lit!: Target;
  matter: Matter;
  private history!: [Target, Target];
  private bloom: Target[] = [];
  private samples = 0;
  private lastKey = '';

  constructor(private readonly gl: GL, tier: Tier) {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('No float render targets');
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.eye = new Program(gl, fullscreen, eye);
    this.accumulate = new Program(gl, fullscreen, accumulate);
    this.down = new Program(gl, fullscreen, bloomDown);
    this.up = new Program(gl, fullscreen, bloomUp);
    this.grade = new Program(gl, fullscreen, grade);
    this.iris = new Program(gl, fullscreen, irisMap);
    this.lids = new Program(gl, fullscreen, lidMap);
    this.programs = [this.eye, this.accumulate, this.down, this.up, this.grade];
    this.matter = new Matter(gl, tier);
  }

  resize(width: number, height: number) {
    if (this.raw?.width === width && this.raw.height === height) return;
    this.freeTargets();
    this.raw = createTarget(this.gl, width, height);
    this.lit = createTarget(this.gl, width, height);
    this.history = [createTarget(this.gl, width, height), createTarget(this.gl, width, height)];
    for (let i = 0, w = width, h = height; i < BLOOM_LEVELS; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      this.bloom.push(createTarget(this.gl, w, h));
    }
    this.samples = 0;
  }

  /** True when every shader has compiled. The first call after that bakes the maps, so the next frame can draw. */
  prepare(): boolean {
    if (this.maps) return true;
    if (![...this.programs, this.iris, this.lids, ...this.matter.programs].every((p) => p.ready)) return false;
    const { gl } = this, { palette, iris, lids } = config;
    const once = (p: Program, width: number, height: number, outputs: number, wrap: number) => {
      p.use().f('uEmber', ...hexToLinear(palette.ember)).f('uBrass', ...hexToLinear(palette.brass))
        .f('uIce', ...hexToLinear(palette.ice)).f('uTeal', ...hexToLinear(palette.teal)).i('uCount', 1);
      const made = bake(gl, p, width, height, outputs, wrap);
      p.dispose();
      return made;
    };
    this.maps = [
      ...once(this.iris, iris.mapWidth, iris.mapHeight, 2, gl.REPEAT),
      ...once(this.lids, lids.mapSize, lids.mapSize, 1, gl.CLAMP_TO_EDGE),
    ];
    this.matter.reset();
    return true;
  }

  setTier(tier: Tier) { this.matter.dispose(); this.matter = new Matter(this.gl, tier); this.matter.reset(); }

  /**
   * Renders one frame and moves matter on by `dt`. The ray-marched part gathers jittered samples over time:
   * a plain average while nothing moves, a running one while it does.
   */
  render(state: SceneState, time: number, dt: number) {
    if (!this.prepare() || !this.maps) return;
    const { gl } = this;
    const { width, height } = this.raw;
    const { camera } = state;
    const key = JSON.stringify(state);
    if (key !== this.lastKey) { this.samples = 0; this.lastKey = key; }
    const n = ++this.samples;
    const aspect = width / height;
    const { palette, grade: g } = config;

    gl.disable(gl.BLEND);
    this.eye.use()
      .tex('uWarm', 0, this.maps[0]).tex('uRest', 1, this.maps[1]).tex('uLids', 2, this.maps[2])
      .f('uRes', width, height)
      .f('uJitter', halton(n, 2) - 0.5, halton(n, 3) - 0.5)
      .f('uLens', halton(n, 5), halton(n, 7))
      .f('uAperture', state.aperture)
      .f('uCam', ...camera.position).f('uRight', ...camera.right).f('uUp', ...camera.up).f('uForward', ...camera.forward)
      .f('uTan', camera.tanHalfFov * aspect, camera.tanHalfFov)
      .f('uDistance', camera.distance)
      .f('uShift', ...state.shift)
      .f('uOpen', state.open)
      .f('uTime', time)
      .f('uEmber', ...hexToLinear(palette.ember)).f('uBrass', ...hexToLinear(palette.brass))
      .f('uIce', ...hexToLinear(palette.ice)).f('uTeal', ...hexToLinear(palette.teal));
    draw(gl, this.raw);

    const [prev, next] = this.history;
    this.accumulate.use().tex('uPrev', 0, prev.tex).tex('uNow', 1, this.raw.tex).f('uBlend', dt > 0 ? Math.max(1 / n, config.temporalBlend) : 1 / n);
    draw(gl, next);
    this.history = [next, prev];

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, next.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.lit.fbo);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    this.matter.advance(dt);
    this.matter.draw(this.lit, state);

    this.down.use();
    let src = this.lit;
    this.bloom.forEach((dst, i) => {
      this.down.tex('uSrc', 0, src.tex).f('uTexel', 1 / src.width, 1 / src.height).f('uFirst', i === 0 ? 1 : 0);
      draw(gl, dst);
      src = dst;
    });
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
      .f('uCentre', ...state.shift)
      .f('uVoid', ...hexToLinear(palette.void)).f('uShadow', ...hexToLinear(palette.shadow));
    draw(gl, null);
  }

  private freeTargets() {
    [this.raw, this.lit, ...(this.history ?? []), ...this.bloom].forEach((t) => t && disposeTarget(this.gl, t));
    this.bloom = [];
  }

  dispose() {
    this.freeTargets();
    this.matter.dispose();
    if (this.maps) this.maps.forEach((t) => this.gl.deleteTexture(t)); else [this.iris, this.lids].forEach((p) => p.dispose());
    this.programs.forEach((p) => p.dispose());
    this.gl.deleteVertexArray(this.vao);
  }
}
