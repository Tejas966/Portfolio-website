import { config, hexToLinear } from '../config';
import { signCamera, type SceneState } from '../director';
import { LIST_SIDE, monogramPoints, notePoints, SURVEY_COUNT } from '../formations';
import { amount } from '../ledger';
import { emberFragment, emberVertex, matterFragment, matterInit, matterShape, matterStep, matterVertex, rippleFragment, rippleVertex } from '../shaders/matter';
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
  private readonly shape: Program;
  private readonly ember: Program;
  private readonly sign: WebGLTexture;
  private note?: WebGLTexture;
  readonly programs: Program[];
  private readonly full: boolean;
  private stores: [Store, Store];
  /** Offsets between where physics has a particle and where it is drawn. */
  private offsets: [Store, Store];
  /** Seconds the offsets still need after the last shape lets go. */
  private settling = 0;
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
    this.shape = new Program(gl, fullscreen, matterShape);
    this.ember = new Program(gl, emberVertex, emberFragment);
    this.programs = [this.init, this.step, this.points, this.ripples, this.shape, this.ember];
    this.stores = [this.createStore(), this.createStore()];
    this.offsets = [this.createStore(), this.createStore()];
    this.sign = this.createList(monogramPoints());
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

  private createList(points: Float32Array): WebGLTexture {
    const { gl } = this, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG32F, LIST_SIDE, LIST_SIDE);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LIST_SIDE, LIST_SIDE, gl.RG, gl.FLOAT, points);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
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
    this.settling = 0;
    this.init.use().f('uSide', this.side);
    this.into(this.stores[0]);
    this.clearOffsets();
  }

  /** Runs both simulation shaders once, so their first real use doesn't stutter. Follow with `reset`. */
  rehearse() {
    this.step.use().f('uSide', this.side);
    this.into(this.stores[1]);
    this.shape.use().f('uSide', this.side);
    this.into(this.offsets[1]);
  }

  private clearOffsets() {
    const { gl } = this;
    this.offsets.forEach((o) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, o.fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
  }

  advance(seconds: number, state: SceneState) {
    if (seconds <= 0) return;
    const dt = Math.min(seconds, MAX_DT);
    this.clock += dt;
    const [now, next] = this.stores;
    this.step.use().tex('uPos', 0, now.pos).tex('uVel', 1, now.vel).f('uSide', this.side).f('uDt', dt).f('uTime', this.clock);
    this.into(next);
    this.stores = [next, now];

    const { rings, survey, sign, rest, note } = state.forms;
    if (rings + survey + sign + rest + note > 0) this.settling = 9;
    else if (this.settling > 0 && (this.settling -= dt) <= 0) this.clearOffsets();
    if (this.settling <= 0) return;
    if (note > 0 && !this.note) {
      const points = notePoints(config.note.text, config.note.radius);
      if (points) this.note = this.createList(points);
    }
    const [from, to] = this.offsets, { position, right, up, forward } = signCamera, [x, , z] = state.camera.position;
    this.shape.use()
      .tex('uPos', 0, next.pos).tex('uVel', 1, next.vel).tex('uPrevPos', 2, now.pos).tex('uPrevVel', 3, now.vel)
      .tex('uOff', 4, from.pos).tex('uOffVel', 5, from.vel).tex('uSign', 6, this.sign).tex('uNoteList', 7, this.note ?? this.sign)
      .f('uSide', this.side).f('uDt', dt).f('uTime', this.clock).v4('uForms', rings, survey, sign, rest)
      .f('uNote', this.note ? note : 0).f('uNoteTurn', Math.atan2(x, z))
      .f('uSignCam', ...position).f('uSignRight', ...right).f('uSignUp', ...up).f('uSignForward', ...forward);
    this.into(to);
    this.offsets = [to, from];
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
      .f('uAperture', state.aperture).f('uFocus', state.focus).f('uMass', state.mass).f('uDust', state.dust)
      .f('uIce', ...hexToLinear(palette.ice)).f('uBrass', ...hexToLinear(palette.brass));

    const shown = Math.min(this.count, matter.ripples);
    if (state.dust > 0.01) {
      view(this.ripples).f('uShare', shown / this.count).f('uRippleGain', matter.rippleGain);
      gl.drawArrays(gl.POINTS, 0, shown);
    }

    const gain = matter.gain * (this.count / 100_000) ** -0.8 * packing, { rings, survey, sign, rest, note } = state.forms;
    view(this.points).tex('uOff', 2, this.offsets[0].pos).v4('uForms', rings, survey, sign, rest).f('uNote', this.note ? note : 0)
      // The particles sharing a survey point add up to one light of the same brightness on every tier.
      .f('uPerPoint', SURVEY_COUNT / this.count / gain)
      .f('uGain', gain)
      .f('uEmber', ...hexToLinear(palette.ember)).f('uTeal', ...hexToLinear(palette.teal)).f('uVeto', ...hexToLinear(palette.veto));
    this.points.f('uSparks', Math.min(1, (matter.sparks * Math.min(1, unit / 33)) / this.count));
    gl.drawArrays(gl.POINTS, 0, this.count);

    const { ember } = state;
    if (ember.light > 0 && ember.approach > 0) {
      view(this.ember).f('uTarget', ...ember.target).f('uApproach', ember.approach).f('uSince', ember.since).f('uLight', ember.light)
        .f('uEmber', ...hexToLinear(palette.ember)).f('uVeto', ...hexToLinear(palette.veto));
      gl.drawArraysInstanced(gl.POINTS, 0, config.ember.fragments, 2);
    }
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
    gl.deleteTexture(this.sign);
    if (this.note) gl.deleteTexture(this.note);
    [...this.stores, ...this.offsets].forEach((s) => { gl.deleteFramebuffer(s.fbo); gl.deleteTexture(s.pos); gl.deleteTexture(s.vel); });
    this.programs.forEach((p) => p.dispose());
  }
}
