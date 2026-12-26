import { useEffect, useRef } from 'react';

/**
 * The scene behind the home page. Decorative: hidden from assistive tech, and it never takes a click.
 * Its code is a separate chunk, fetched only once the page's text has been painted and the browser is idle.
 */
export default function InvariantCanvas({ reduced }: { reduced: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let scene: { destroy: () => void } | null = null, gone = false;
    const begin = () => void import('./index').then(({ createScene }) => {
      if (!gone && ref.current) scene = createScene(ref.current, { reduced });
    });
    // Safari has no requestIdleCallback.
    const idle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(begin, { timeout: 1500 });
    return () => { gone = true; cancel(id); scene?.destroy(); };
  }, [reduced]);
  return <canvas ref={ref} className="cc-scene" aria-hidden="true" />;
}
