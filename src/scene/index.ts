import { direct, type Viewport } from './director';
import type { Tier } from './engine/matter';
import { Renderer } from './engine/renderer';

export interface SceneOptions {
  /** Element whose centre the eye should sit on. Read from the real layout, so it follows text changes. */
  anchor?: () => DOMRect | undefined;
  /** Boxes of text to keep dark behind. */
  words?: () => DOMRect[];
  reduced?: boolean;
  tier?: Tier;
}

export interface Scene { destroy: () => void }

/** Samples averaged for one finished still. */
const STILL_SAMPLES = 64;

/** Mounts the scene on a canvas. Returns null when the device can't run it; the caller keeps its fallback. */
export function createScene(canvas: HTMLCanvasElement, options: SceneOptions = {}): Scene | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let renderer: Renderer;
  try { renderer = new Renderer(gl, options.tier ?? 'high'); } catch (error) { if (import.meta.env.DEV) console.error(error); return null; }

  let raf = 0, taken = 0, last = 0;
  let progress = 0, time = 0;

  const viewport = (): Viewport => {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const x = (v: number) => (v / width) * 2 - 1, y = (v: number) => 1 - (v / height) * 2;
    const r = options.anchor?.();
    return {
      width, height,
      anchor: r && r.width ? [x(r.left + r.width / 2), y(r.top + r.height / 2)] : undefined,
      words: options.words?.().filter((b) => b.width && b.bottom > 0 && b.top < height).map((b) => [x(b.left), y(b.bottom), x(b.right), y(b.top)] as const),
    };
  };
  const fit = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    renderer.resize(w, h);
  };
  const frame = (dt: number) => {
    if (!renderer.prepare()) return;
    time += dt;
    fit();
    renderer.render(direct(progress, time, viewport()), time, dt);
  };

  const loop = (now: number) => {
    const dt = options.reduced || !last ? 0 : Math.min((now - last) / 1000, 1 / 20);
    last = now;
    frame(dt);
    // Reduced motion gets a finished photograph, then the loop stops.
    raf = options.reduced && ++taken >= STILL_SAMPLES ? 0 : requestAnimationFrame(loop);
  };
  const start = () => { taken = 0; last = 0; if (!raf && !document.hidden) raf = requestAnimationFrame(loop); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const onVisibility = () => (document.hidden ? stop() : start());
  const observer = new ResizeObserver(() => { if (!raf) start(); });
  observer.observe(canvas);
  document.addEventListener('visibilitychange', onVisibility);
  // Browsers paint a lost canvas white. Hide it at once, so the page falls back to its own dark background.
  const onLost = (event: Event) => { event.preventDefault(); stop(); canvas.style.visibility = 'hidden'; };
  canvas.addEventListener('webglcontextlost', onLost);

  if (import.meta.env.DEV) {
    // Fixed frames without the animation loop, for screenshots and tests.
    window.__scene = {
      ready: () => renderer.prepare(),
      step: (s) => {
        stop();
        observer.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        if (s.tier) renderer.setTier(s.tier);
        if (s.reset) { renderer.matter.reset(); time = 0; }
        progress = s.progress ?? progress;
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
      step: (s: { progress?: number; time?: number; tier?: Tier; dt?: number; frames?: number; reset?: boolean }) => void;
      ready: () => boolean;
      audit: () => ReturnType<Renderer['matter']['audit']>;
      info: () => string;
    };
  }
}
