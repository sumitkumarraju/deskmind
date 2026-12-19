import { Composition } from 'remotion';
import { Launch } from './Launch';
import T from './timeline.json';

export const Root = () => (
  <>
    <Composition id="Launch" component={Launch} durationInFrames={T.total} fps={T.fps} width={1920} height={1080} />
  </>
);
