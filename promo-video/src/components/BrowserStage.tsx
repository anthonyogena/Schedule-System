import React from 'react';
import {
  OffthreadVideo,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { COLORS, FONTS } from '../theme';

type BrowserStageProps = {
  url: string;
  videoPath: string;
  width?: number;
  height?: number;
  tiltDirection?: 'left' | 'right' | 'center';
};

export const BrowserStage: React.FC<BrowserStageProps> = ({
  url,
  videoPath,
  width = 1408,
  height = 834,
  tiltDirection = 'left',
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 20, stiffness: 95, mass: 0.9 },
  });

  const baseRotateY =
    tiltDirection === 'left' ? -4.5 : tiltDirection === 'right' ? 4.5 : 0;
  const rotateY = interpolate(enter, [0, 1], [baseRotateY, 0]);
  const rotateX = interpolate(enter, [0, 1], [5.5, 0]);
  const translateY = interpolate(enter, [0, 1], [44, 0]);
  const frameOpacity = interpolate(frame, [0, 18], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        width,
        height,
        opacity: frameOpacity,
        transform: `perspective(1900px) translateY(${translateY}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg)`,
        borderRadius: 20,
        backgroundColor: COLORS.surface,
        border: `1.5px solid ${COLORS.border}`,
        boxShadow:
          '0 28px 80px -18px rgba(15, 23, 42, 0.16), 0 10px 26px -10px rgba(22, 101, 52, 0.10)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Browser Top Chrome */}
      <div
        style={{
          height: 42,
          padding: '0 18px',
          backgroundColor: COLORS.surfaceSubtle,
          borderBottom: `1px solid ${COLORS.border}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#F87171' }} />
          <span style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#FBBF24' }} />
          <span style={{ width: 11, height: 11, borderRadius: '50%', backgroundColor: '#34D399' }} />
        </div>
        <div
          style={{
            padding: '4px 20px',
            borderRadius: 999,
            backgroundColor: COLORS.surface,
            border: `1px solid ${COLORS.border}`,
            fontFamily: FONTS.sans,
            fontSize: 13,
            fontWeight: 500,
            color: COLORS.textSecondary,
            minWidth: 360,
            textAlign: 'center',
          }}
        >
          {url}
        </div>
        <div
          style={{
            padding: '3px 10px',
            borderRadius: 999,
            backgroundColor: COLORS.greenSoft,
            color: COLORS.greenDeep,
            fontFamily: FONTS.sans,
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          Live Recording
        </div>
      </div>

      {/* Unclipped 16:9 Live Recording Viewport */}
      <div
        style={{
          position: 'relative',
          flex: 1,
          overflow: 'hidden',
          backgroundColor: COLORS.surface,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <OffthreadVideo
          src={staticFile(videoPath)}
          muted
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            backgroundColor: COLORS.surface,
          }}
        />
      </div>
    </div>
  );
};
