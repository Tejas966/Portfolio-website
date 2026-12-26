import { config, hexToLinear } from '../config';
import type { SceneState } from '../director';
import { accumulate, bloomDown, bloomUp, fullscreen, grade } from '../shaders/post';
import { eye } from '../shaders/eye';
import { createTarget, disposeTarget, draw, Program, type GL, type Target } from './gl';

const BLOOM_LEVELS = 6;

/** Low-discrepancy jitter: consecutive frames fill the pixel and the lens evenly. */
const halton = (i: number, base: number) => { let f = 1, r = 0; while (i > 0) { f /= base; r += f * (i % base); i = Math.floor(i / base); } return r; };

export class Renderer {
  private readonly eye: Program;
  private readonly accumulate: Program;
  private readonly down: Program;
  private readonly up: Program;
  private readonly grade: Program;
  private readonly vao: WebGLVertexArrayObject;
  private raw!: Target;
  private history!: [Target, Target];
  private bloom: Target[] = [];
  private samples = 0;
  private lastKey = '';

  constructor(private readonly gl: GL) {
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('No float render targets');
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    this.eye = new Program(gl, fullscreen, eye);
    this.accumulate = new Program(gl, fullscreen, accumulate);
    this.down = new Program(gl, fullscreen, bloomDown);
    this.up = new Program(gl, fullscreen, bloomUp);
    this.grade = new Program(gl, fullscreen, grade);
  }

  resize(width: number, height: number) {
    if (this.raw?.width === width && this.raw.height === height) return;
    this.freeTargets();
    this.raw = createTarget(this.gl, width, height);
    this.history = [createTarget(this.gl, width, height), createTarget(this.gl, width, height)];
    for (let i = 0, w = width, h = height; i < BLOOM_LEVELS; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      this.bloom.push(createTarget(this.gl, w, h));
    }
    this.samples = 0;
  }

  /** Renders one jittered sample. While nothing in `state` changes, samples average into a clean photograph. */
  render(state: SceneState, time: number) {
    const { gl } = this;
    const { width, height } = this.raw;
    const { camera } = state;
    const key = JSON.stringify([state, time]);
    if (key !== this.lastKey) { this.samples = 0; this.lastKey = key; }
    const n = ++this.samples;
    const aspect = width / height;
    const { palette, grade: g } = config;

    gl.disable(gl.BLEND);
    this.eye.use()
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
    this.accumulate.use().tex('uPrev', 0, prev.tex).tex('uNow', 1, this.raw.tex).f('uBlend', 1 / n);
    draw(gl, next);
    this.history = [next, prev];

    this.down.use();
    let src = next;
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
      .tex('uSrc', 0, next.tex).tex('uBloom', 1, this.bloom[0].tex)
      .f('uRes', width, height).f('uExposure', state.exposure).f('uBloomMix', g.bloom / BLOOM_LEVELS)
      .f('uVignette', g.vignette).f('uAberration', g.aberration).f('uGrain', g.grain).f('uTime', time)
      .f('uCentre', ...state.shift)
      .f('uVoid', ...hexToLinear(palette.void)).f('uShadow', ...hexToLinear(palette.shadow));
    draw(gl, null);
  }

  private freeTargets() {
    [this.raw, ...(this.history ?? []), ...this.bloom].forEach((t) => t && disposeTarget(this.gl, t));
    this.bloom = [];
  }

  dispose() {
    this.freeTargets();
    [this.eye, this.accumulate, this.down, this.up, this.grade].forEach((p) => p.dispose());
    this.gl.deleteVertexArray(this.vao);
  }
}
