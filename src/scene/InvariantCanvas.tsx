import { useEffect, useRef } from 'react';
import type { Scene } from './index';

/** Set for the rest of the visit once this device has proved too slow, so a reload doesn't make it prove it again. */
const STORE = 'scene';
const slowBefore = () => { try { return sessionStorage.getItem(STORE) === 'still'; } catch { return false; } };
const remember = () => { try { sessionStorage.setItem(STORE, 'still'); } catch { /* storage blocked: it will find out again */ } };
const savesData = () =>
  !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData || window.matchMedia('(prefers-reduced-data: reduce)').matches;

/**
 * The scene behind the home page. Decorative: hidden from assistive tech, and it never takes a click.
 * Its code is a separate chunk, fetched only once the page's text has been painted and the browser is idle.
 *
 * Where it can't or shouldn't run, `scene-still` on <html> shows pre-rendered pictures instead (site.css).
 * `scene-short` also closes the empty stretches of page that only the moving scene has a use for.
 */
export default function InvariantCanvas({ reduced }: { reduced: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const holder = ref.current!, { classList } = document.documentElement;
    const calm = reduced || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const still = calm || !('WebGL2RenderingContext' in window) || savesData() || slowBefore();
    classList.toggle('scene-still', still);
    classList.toggle('scene-short', still); // decided before the page is measured, so nothing moves under the reader
    const tidy = () => classList.remove('scene-still', 'scene-short');
    if (still) return tidy;

    // A canvas of its own for every start: a context can't be opened twice on the same one.
    const canvas = document.createElement('canvas');
    canvas.className = 'cc-scene';
    canvas.setAttribute('aria-hidden', 'true');
    holder.append(canvas);
    let scene: Scene | null = null, gone = false, timer = 0;
    const end = () => { scene?.destroy(); scene = null; canvas.remove(); };
    const begin = () => void import('./index').then(({ createScene }) => {
      if (gone) return;
      scene = createScene(canvas, {
        root: holder.parentElement!,
        onState: (state) => {
          canvas.classList.toggle('is-live', state === 'live');
          classList.toggle('scene-still', state !== 'live');
          if (state !== 'stop') return;
          remember();
          timer = window.setTimeout(end, 1000); // once the crossfade is over
        },
      });
      if (!scene) { classList.add('scene-still'); canvas.remove(); }
    }).catch(() => classList.add('scene-still')); // the chunk didn't arrive: offline, or a new version was deployed
    // Safari has no requestIdleCallback.
    const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(begin, { timeout: 1500 });
    return () => { gone = true; cancel(id); window.clearTimeout(timer); end(); tidy(); };
  }, [reduced]);
  return <div ref={ref} aria-hidden="true" />;
}
