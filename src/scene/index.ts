import { config } from './config';
import { direct } from './director';
import { GpuClock } from './engine/gl';
import { Renderer } from './engine/renderer';
import { Page } from './page';
import { Governor, range, type Rung, type Tier } from './quality';

export interface SceneOptions {
  /** The part of the page the scene belongs to. */
  root: HTMLElement;
  /** `live` once there is a picture to show, `still` when there is none for now, `stop` when there won't be one again. */
  onState: (state: 'live' | 'still' | 'stop') => void;
}
export interface Scene { destroy: () => void }

/** A context lost more often than this is not coming back to stay. */
const MAX_LOSSES = 2;

/** Mounts the scene on a canvas. The page works without it: whatever fails here only means that a still is shown. */
export function createScene(canvas: HTMLCanvasElement, { root, onState }: SceneOptions): Scene | null {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: true, // no GPU, only software: a still is better for everyone
  });
  if (!gl) return null;

  const device = { width: window.innerWidth, touch: window.matchMedia('(pointer: coarse)').matches, memory: (navigator as { deviceMemory?: number }).deviceMemory };
  let renderer: Renderer | null = null, governor: Governor, clock: GpuClock, rung: Pick<Rung, 'tier' | 'scale' | 'step'>;
  /** Builds everything on the GPU. Runs again after a lost context, which takes every object with it. */
  const build = (): boolean => {
    const { start, top } = range(device);
    governor = new Governor(start, top);
    rung = governor.now;
    clock = new GpuClock(gl);
    try { renderer = new Renderer(gl, rung.tier); } catch (error) { if (import.meta.env.DEV) console.error(error); return false; }
    renderer.setQuality(rung);
    return true;
  };
  if (!build()) return null;

  const page = new Page(root);
  let raf = 0, last = 0, time = 0, losses = 0, live = false;
  let film: number | undefined;

  const frame = (dt: number) => {
    if (!renderer?.prepare()) return;
    time += dt;
    const ratio = Math.min(window.devicePixelRatio || 1, config.quality.maxRatio) * rung.scale, { clientWidth: width, clientHeight: height } = canvas;
    const w = Math.max(2, Math.round(width * ratio)), h = Math.max(2, Math.round(height * ratio));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    renderer.resize(w, h);
    const { progress, viewport } = page.read(width, height, dt, film);
    const state = direct(progress, time, viewport);
    clock.begin();
    renderer.render(state, time, dt);
    clock.end();
    const unit = height / (2 * state.camera.tanHalfFov * state.camera.distance);
    page.pupil = { x: ((state.shift[0] + 1) / 2) * width, y: ((1 - state.shift[1]) / 2) * height, radius: state.eye * state.iris > 0.05 ? 2.6 * unit : 0 };
    if (!live) { live = true; canvas.style.visibility = ''; onState('live'); }
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const interval = last ? now - last : 0;
    last = now;
    const drawn = live;
    frame(Math.min(interval / 1000, 1 / 20));
    if (!drawn || !interval) return;
    const verdict = governor.sample(interval, clock.read());
    if (verdict === 'change') { rung = governor.now; renderer!.setQuality(rung); }
    if (verdict === 'stop') { stop(); live = false; onState('stop'); }
  };
  const start = () => { last = 0; if (!raf && renderer && !document.hidden) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVisibility = () => (document.hidden ? stop() : start());
  // The page changes height when fonts load, the reel pins or the window resizes; the film follows.
  const observer = new ResizeObserver(() => page.measure());
  observer.observe(canvas);
  observer.observe(document.body);
  document.addEventListener('visibilitychange', onVisibility);

  const onLost = (event: Event) => {
    event.preventDefault(); // without this the browser never gives the context back
    stop();
    renderer = null; // its objects went with the context
    live = false;
    canvas.style.visibility = 'hidden'; // a canvas without its context can show as white: no fading that out
    onState(++losses > MAX_LOSSES ? 'stop' : 'still');
  };
  const onRestored = () => { if (losses <= MAX_LOSSES && build()) start(); };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  start();
  console.info('The books are kept in the pupil. Hold its gaze.');

  if (import.meta.env.DEV) {
    // Fixed frames without the animation loop, for screenshots and tests.
    window.__scene = {
      ready: () => !!renderer?.prepare(),
      step: (s) => {
        stop();
        observer.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        page.measure();
        if (s.rung !== undefined) rung = config.quality.ladder[s.rung];
        if (s.tier) rung = { tier: s.tier, scale: 1, step: 1 };
        renderer!.setQuality(rung);
        if (s.reset) { renderer!.matter.reset(); time = 0; }
        if (s.settle) renderer!.settle();
        film = s.progress;
        time = s.time ?? time;
        for (let i = 0; i < (s.frames ?? 1); i++) frame(s.dt ?? 0);
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for the GPU, so timings mean something
      },
      audit: () => renderer!.matter.audit(),
      info: () => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; },
      quality: () => ({ rung: governor.rung, ...rung, count: renderer?.matter.count ?? 0, live, losses }),
    };
  }

  return {
    destroy() {
      stop();
      observer.disconnect();
      page.destroy();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
      clock.dispose();
      renderer?.dispose();
      // The canvas goes away with the scene. Hand its memory back now instead of whenever it is collected.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      if (import.meta.env.DEV) delete window.__scene;
    },
  };
}

declare global {
  interface Window {
    __scene?: {
      /** `progress` is a film position (0–7, see director/film.ts); left out, the page's scroll decides. */
      step: (s: { progress?: number; time?: number; tier?: Tier; rung?: number; dt?: number; frames?: number; reset?: boolean; settle?: boolean }) => void;
      audit: () => ReturnType<Renderer['matter']['audit']>;
      ready: () => boolean;
      info: () => string;
      quality: () => { rung: number; tier: Tier; scale: number; step: number; count: number; live: boolean; losses: number };
    };
  }
}
