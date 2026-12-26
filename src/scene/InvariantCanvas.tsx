import { useEffect, useRef } from 'react';

/** Mounts the scene behind the page. Decorative: hidden from assistive tech, and it never takes a click. */
export default function InvariantCanvas({ anchor }: { anchor?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let scene: { destroy: () => void } | null = null, gone = false;
    void import('./index').then(({ createScene }) => {
      if (gone || !ref.current) return;
      scene = createScene(ref.current, { anchor: () => (anchor ? document.querySelector(anchor)?.getBoundingClientRect() : undefined) });
    });
    return () => { gone = true; scene?.destroy(); };
  }, [anchor]);
  return <canvas ref={ref} aria-hidden="true" style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}
