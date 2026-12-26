import { direct, type Viewport } from './director';
import { Renderer } from './engine/renderer';

export interface SceneOptions {
  /** Element whose centre the eye should sit on. Read from the real layout, so it follows text changes. */
  anchor?: () => DOMRect | undefined;
  reduced?: boolean;
}

export interface Scene { destroy: () => void }

/** Samples averaged for one finished still. */
const STILL_SAMPLES = 64;

/** Mounts the scene on a canvas. Returns null when the device can't run it; the caller keeps its fallback. */
export function createScene(canvas: HTMLCanvasElement, options: SceneOptions = {}): Scene | null {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  let renderer: Renderer;
  try { renderer = new Renderer(gl); } catch (error) { if (import.meta.env.DEV) console.error(error); return null; }

  let raf = 0, taken = 0;
  let progress = 0, time = 0;

  const viewport = (): Viewport => {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const r = options.anchor?.();
    return { width, height, anchor: r && r.width ? [((r.left + r.width / 2) / width) * 2 - 1, 1 - ((r.top + r.height / 2) / height) * 2] : undefined };
  };
  const fit = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = Math.max(2, Math.round(canvas.clientWidth * dpr)), h = Math.max(2, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    renderer.resize(w, h);
  };
  const sample = () => { fit(); renderer.render(direct(progress, time, viewport()), time); };

  // Phase 1 is a photograph: expose a fixed number of samples, then stop drawing.
  const loop = () => { sample(); raf = ++taken < STILL_SAMPLES ? requestAnimationFrame(loop) : 0; };
  const expose = () => { taken = 0; if (!raf) raf = requestAnimationFrame(loop); };
  const observer = new ResizeObserver(expose);
  observer.observe(canvas);

  if (import.meta.env.DEV) {
    // Fixed frames without the animation loop, for screenshots and tests.
    window.__scene = {
      step: (s) => {
        cancelAnimationFrame(raf);
        raf = 0; taken = STILL_SAMPLES;
        observer.disconnect();
        progress = s.progress ?? progress;
        for (let i = 0; i < (s.frames ?? 1); i++) { time = (s.time ?? time) + (s.dt ?? 0) * i; sample(); }
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for the GPU, so timings mean something
      },
      info: () => { const e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'unknown'; },
    };
  }

  return {
    destroy() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.dispose();
      if (import.meta.env.DEV) delete window.__scene;
    },
  };
}

declare global {
  interface Window {
    __scene?: {
      step: (s: { progress?: number; time?: number; tier?: string; dt?: number; frames?: number }) => void;
      info: () => string;
    };
  }
}
