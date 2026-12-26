import { useSearchParams } from 'react-router-dom';
import InvariantCanvas from '../../scene/InvariantCanvas';
import { MotionProvider } from '../../site/motion';
import Layout from '../../site/Layout';
import Home from '../../site/pages/Home';
import './invariant.css';

/** Dev-only: the scene alone (?text=0) or behind the real home page. The live site doesn't load it yet. */
export default function InvariantPreview() {
  const [params] = useSearchParams();
  const text = params.get('text') !== '0';
  return (
    <div className="inv">
      <InvariantCanvas anchor={text ? '.inv .cc-eye' : undefined} />
      {text && <MotionProvider><Layout><Home /></Layout></MotionProvider>}
    </div>
  );
}
