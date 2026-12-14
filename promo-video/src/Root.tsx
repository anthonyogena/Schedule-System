import React from 'react';
import { Composition } from 'remotion';
import { PlanoraPromo } from './PlanoraPromo';
import { VIDEO } from './theme';

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="PlanoraPromo"
      component={PlanoraPromo}
      durationInFrames={VIDEO.totalFrames}
      fps={VIDEO.fps}
      width={VIDEO.width}
      height={VIDEO.height}
    />
  );
};
