import { config, hexToLinear } from '../config';
import type { SceneState } from '../director';
import { amount } from '../ledger';
import { matterFragment, matterInit, matterStep, matterVertex, rippleFragment, rippleVertex } from '../shaders/matter';
import { fullscreen } from '../shaders/post';
import { Program, type GL, type Target } from './gl';

interface Store { fbo: WebGLFramebuffer; pos: WebGLTexture; vel: WebGLTexture }

export type Tier = keyof typeof config.matter.tiers;

/** Largest step the integrator takes; a long pause becomes slow motion instead of a jump. */
const MAX_DT = 1 / 30;

/** The particle system: two state textures, stepped by a fragment shader and drawn as points. */
export class Matter {
  readonly count: number;
  private readonly side: number;
  private readonly init: Program;
  private readonly step: Program;
  private readonly points: Program;
  private readonly ripples: Program;
  readonly programs: Program[];
  private readonly full: boolean;
  private stores: [Store, Store];
  private clock = 0;

  constructor(private readonly gl: GL, tier: Tier) {
    this.side = config.matter.tiers[tier];
    this.count = this.side * this.side;
    // Without full float targets, half floats still hold every state code exactly.
    this.full = !!gl.getExtension('EXT_color_buffer_float');
    this.init = new Program(gl, fullscreen, matterInit);
    this.step = new Program(gl, fullscreen, matterStep);
    this.points = new Program(gl, matterVertex, matterFragment);
    this.ripples = new Program(gl, rippleVertex, rippleFragment);
    this.programs = [this.init, this.step, this.points, this.ripples];
    this.stores = [this.createStore(), this.createStore()];
  }

  private createStore(): Store {
    const { gl, side } = this;
    const texture = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, this.full ? gl.RGBA32F : gl.RGBA16F, side, side);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    };
    const pos = texture(), vel = texture(), fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    return { fbo, pos, vel };
  }

  private into(store: Store) {
    const { gl, side } = this;
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, store.fbo);
    gl.viewport(0, 0, side, side);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Sets the opening state; needed once before the first step. The same seed always replays the same story. */
  reset() {
    this.clock = 0;
    this.init.use().f('uSide', this.side);
    this.into(this.stores[0]);
  }

  advance(seconds: number) {
    if (seconds <= 0) return;
    const dt = Math.min(seconds, MAX_DT);
    this.clock += dt;
    const [now, next] = this.stores;
    this.step.use().tex('uPos', 0, now.pos).tex('uVel', 1, now.vel).f('uSide', this.side).f('uDt', dt).f('uTime', this.clock);
    this.into(next);
    this.stores = [next, now];
  }

  draw(target: Target, state: SceneState) {
    const { gl } = this, { camera } = state, { palette, matter } = config;
    const aspect = target.width / target.height;
    // A smaller eye packs the same matter into fewer pixels, so each point gives less light.
    const unit = target.height / (2 * camera.tanHalfFov * camera.distance);
    const packing = Math.min(1.25, (unit / 33) ** 1.4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); // light adds up; alpha still marks the pupil
    const view = (p: Program) => p.use()
      .tex('uPos', 0, this.stores[0].pos).tex('uVel', 1, this.stores[0].vel)
      .f('uSide', this.side).f('uRes', target.width, target.height).f('uTime', this.clock)
      .f('uCam', ...camera.position).f('uRight', ...camera.right).f('uUp', ...camera.up).f('uForward', ...camera.forward)
      .f('uTan', camera.tanHalfFov * aspect, camera.tanHalfFov).f('uDistance', camera.distance).f('uShift', ...state.shift)
      .boxes('uWords', state.words).i('uWordCount', state.words.length)
      .f('uAperture', state.aperture).f('uTall', aspect < 1 ? 1 : 0)
      .f('uIce', ...hexToLinear(palette.ice)).f('uBrass', ...hexToLinear(palette.brass));

    const shown = Math.min(this.count, matter.ripples);
    view(this.ripples).f('uShare', shown / this.count).f('uRippleGain', matter.rippleGain);
    gl.drawArrays(gl.POINTS, 0, shown);

    view(this.points)
      .f('uGain', matter.gain * (this.count / 100_000) ** -0.8 * packing)
      .f('uEmber', ...hexToLinear(palette.ember)).f('uTeal', ...hexToLinear(palette.teal)).f('uVeto', ...hexToLinear(palette.veto));
    this.points.f('uSparks', Math.min(1, (matter.sparks * Math.min(1, unit / 33)) / this.count));
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.disable(gl.BLEND);
  }

  /** Development only: reads the real GPU state back and balances the books, state by state. */
  audit() {
    const { gl, side } = this;
    const read = (attachment: number) => {
      const out = new Float32Array(side * side * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.stores[0].fbo);
      gl.readBuffer(attachment);
      gl.readPixels(0, 0, side, side, gl.RGBA, gl.FLOAT, out);
      return out;
    };
    const pos = read(gl.COLOR_ATTACHMENT0), vel = read(gl.COLOR_ATTACHMENT1);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    const names = ['proposed', 'checked', 'accepted', 'vetoed'];
    const states = Object.fromEntries(names.map((s) => [s, { count: 0, sum: 0 }]));
    let split = 0, asymmetric = 0, broken = 0, momentum = 0;
    for (let i = 0; i < this.count; i++) {
      const code = vel[i * 4 + 3], s = states[names[code % 4]];
      if (!s || !Number.isFinite(pos[i * 4])) { broken++; continue; }
      s.count++;
      s.sum += amount(i);
      if (i & 1) {
        const a = (i - 1) * 4, b = i * 4;
        if (vel[a + 3] !== code || pos[a + 3] !== pos[b + 3]) split++;
        if (pos[a] !== -pos[b] || pos[a + 1] !== -pos[b + 1] || pos[a + 2] !== -pos[b + 2]) asymmetric++;
        momentum += Math.abs(vel[a] + vel[b]) + Math.abs(vel[a + 1] + vel[b + 1]) + Math.abs(vel[a + 2] + vel[b + 2]);
      }
    }
    return { seconds: +this.clock.toFixed(2), count: this.count, states, split, asymmetric, momentum, broken };
  }

  dispose() {
    const { gl } = this;
    this.stores.forEach((s) => { gl.deleteFramebuffer(s.fbo); gl.deleteTexture(s.pos); gl.deleteTexture(s.vel); });
    this.programs.forEach((p) => p.dispose());
  }
}
