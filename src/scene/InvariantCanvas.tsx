import { useEffect, useRef } from 'react';
import type { Tier } from './engine/matter';

/** The box of the words themselves; a block element's own box runs the full width of its container. */
function inkOf(element: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect();
}

/** Mounts the scene behind the page. Decorative: hidden from assistive tech, and it never takes a click. */
export default function InvariantCanvas({ anchor, words, reduced, tier }: { anchor?: string; words?: string; reduced?: boolean; tier?: Tier }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let scene: { destroy: () => void } | null = null, gone = false;
    void import('./index').then(({ createScene }) => {
      if (gone || !ref.current) return;
      scene = createScene(ref.current, {
        reduced, tier,
        words: () => (words ? [...document.querySelectorAll(words)].map(inkOf) : []),
        anchor: () => (anchor ? document.querySelector(anchor)?.getBoundingClientRect() : undefined),
      });
    });
    return () => { gone = true; scene?.destroy(); };
  }, [anchor, words, reduced, tier]);
  return <canvas ref={ref} aria-hidden="true" style={{ position: 'fixed', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}
