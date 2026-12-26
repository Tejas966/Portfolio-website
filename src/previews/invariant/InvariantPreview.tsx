import { useSearchParams } from 'react-router-dom';
import InvariantCanvas from '../../scene/InvariantCanvas';
import type { Tier } from '../../scene/engine/matter';
import { MotionProvider, useReducedMotion } from '../../site/motion';
import Layout from '../../site/Layout';
import Home from '../../site/pages/Home';
import './invariant.css';

const WORDS = '.cc-top__name, .cc-top nav, .cc-watcher__cap, .cc-hero__role, .cc-hero__id, .cc-hero__mask, .cc-hero__foot > p, .cc-hero__foot .cc-actions';

/** Dev-only: the scene alone (?text=0, ?tier=low|high|ultra) or behind the real home page. The live site doesn't load it yet. */
export default function InvariantPreview() {
  const [params] = useSearchParams();
  const text = params.get('text') !== '0';
  const tier = (params.get('tier') ?? 'high') as Tier; // low, high or ultra
  const reduced = useReducedMotion();
  return (
    <div className="inv">
      <InvariantCanvas anchor={text ? '.inv .cc-eye' : undefined} words={text ? WORDS : undefined} tier={tier} reduced={reduced} />
      {text && <MotionProvider><Layout><Home /></Layout></MotionProvider>}
    </div>
  );
}
