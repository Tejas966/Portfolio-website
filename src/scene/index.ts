import { direct } from './director';
import type { Tier } from './engine/matter';
import { Renderer } from './engine/renderer';
import { Page } from './page';

export interface SceneOptions { reduced?: boolean; tier?: Tier }
export interface Scene { destroy: () => void }

/** Samples averaged for one finished still. */
const STILL_SAMPLES = 64;
/** A still shows the story mid-way, not its first instant. */
const STILL_SECONDS = 12;

/** Mounts the scene on a canvas. Returns null when the device can't run it; the page then keeps its plain dark background. */
export function createScene(canvas: HTMLCanvasElement, options: SceneOptions = {}): Scene | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let renderer: Renderer;
  try { renderer = new Renderer(gl, options.tier ?? 'high'); } catch (error) { if (import.meta.env.DEV) console.error(error); return null; }

  const page = new Page(canvas.parentElement ?? document.body);
  let raf = 0, taken = 0, last = 0, time = 0;
  let film: number | undefined;

  const fit = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    renderer.resize(w, h);
  };
  const frame = (dt: number) => {
    if (!renderer.prepare()) return;
    if (options.reduced && !time) {
      // Let the matter find its places before the one photograph is taken.
      const settled = direct(0, STILL_SECONDS, { width: canvas.clientWidth, height: canvas.clientHeight });
      for (; time < STILL_SECONDS; time += 1 / 30) renderer.matter.advance(1 / 30, settled);
    }
    time += dt;
    fit();
    const { clientWidth: width, clientHeight: height } = canvas;
    const { progress, viewport } = page.read(width, height, canvas.getBoundingClientRect().top, dt, options.reduced ? 0 : film);
    const state = direct(progress, time, viewport);
    renderer.render(state, time, dt);
    const unit = height / (2 * state.camera.tanHalfFov * state.camera.distance);
    page.pupil = { x: ((state.shift[0] + 1) / 2) * width, y: ((1 - state.shift[1]) / 2) * height, radius: state.eye * state.iris > 0.05 ? 2.6 * unit : 0 };
  };

  const loop = (now: number) => {
    const dt = options.reduced || !last ? 0 : Math.min((now - last) / 1000, 1 / 20);
    last = now;
    frame(dt);
    // Reduced motion gets a finished photograph, then the loop stops.
    raf = options.reduced && time && ++taken >= STILL_SAMPLES ? 0 : requestAnimationFrame(loop);
  };
  const start = () => { taken = 0; last = 0; if (!raf && !document.hidden) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVisibility = () => (document.hidden ? stop() : start());
  // The page changes height when fonts load, the reel pins or the window resizes; the film follows.
  const observer = new ResizeObserver(() => { page.measure(); if (!raf) start(); });
  observer.observe(canvas);
  observer.observe(document.body);
  document.addEventListener('visibilitychange', onVisibility);
  // A lost context can't be drawn to. Hide the canvas, so the page falls back to its own dark background.
  const onLost = (event: Event) => { event.preventDefault(); stop(); canvas.style.visibility = 'hidden'; };
  canvas.addEventListener('webglcontextlost', onLost);
  console.info('The books are kept in the pupil. Hold its gaze.');

  if (import.meta.env.DEV) {
    // Fixed frames without the animation loop, for screenshots and tests.
    window.__scene = {
      ready: () => renderer.prepare(),
      step: (s) => {
        stop();
        observer.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        page.measure();
        if (s.tier) renderer.setTier(s.tier);
        if (s.reset) { renderer.matter.reset(); time = 0; }
        film = s.progress;
        time = s.time ?? time;
        for (let i = 0; i < (s.frames ?? 1); i++) frame(s.dt ?? 0);
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for the GPU, so timings mean something
      },
      audit: () => renderer.matter.audit(),
      info: () => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; },
    };
  }

  return {
    destroy() {
      stop();
      observer.disconnect();
      page.destroy();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onLost);
      renderer.dispose();
      if (import.meta.env.DEV) delete window.__scene;
    },
  };
}

declare global {
  interface Window {
    __scene?: {
      /** `progress` is a film position (0–7, see director/film.ts); left out, the page's scroll decides. */
      step: (s: { progress?: number; time?: number; tier?: Tier; dt?: number; frames?: number; reset?: boolean }) => void;
      audit: () => ReturnType<Renderer['matter']['audit']>;
      ready: () => boolean;
      info: () => string;
    };
  }
}
