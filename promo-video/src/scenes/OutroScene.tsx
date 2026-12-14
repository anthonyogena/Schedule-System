import React from 'react';
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { PlanoraBadge } from '../components/PlanoraMark';
import { COLORS, FONTS } from '../theme';

const highlights = [
  'Zero Room & Faculty Conflicts',
  'Department-First Teaching Loads',
  'Fast Multi-Algorithm CSP',
];

export const OutroScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const enter = spring({
    frame,
    fps,
    config: { damping: 16, stiffness: 95 },
  });
  const scale = interpolate(enter, [0, 1], [0.94, 1]);
  const opacity = interpolate(frame, [0, 22], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.canvas,
        backgroundImage: `radial-gradient(${COLORS.border} 1.4px, transparent 1.4px)`,
        backgroundSize: '34px 34px',
        justifyContent: 'center',
        alignItems: 'center',
        opacity,
      }}
    >
      <div
        style={{
          position: 'absolute',
          width: 1080,
          height: 600,
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(21, 128, 61, 0.10) 0%, rgba(248, 250, 252, 0) 70%)',
          pointerEvents: 'none',
        }}
      />

      <div
        style={{
          transform: `scale(${scale})`,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 32,
          maxWidth: 1180,
          padding: '0 80px',
        }}
      >
        <PlanoraBadge scale={1.35} />

        <h2
          style={{
            margin: 0,
            fontFamily: FONTS.display,
            fontSize: 76,
            fontWeight: 800,
            letterSpacing: '-0.035em',
            lineHeight: 1.08,
            color: COLORS.textPrimary,
          }}
        >
          Zero conflicts. Hours saved.{' '}
          <span style={{ color: COLORS.greenDeep }}>Total academic control.</span>
        </h2>

        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', justifyContent: 'center' }}>
          {highlights.map((item, idx) => {
            const pillOpacity = interpolate(frame, [30 + idx * 14, 52 + idx * 14], [0, 1], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            return (
              <div
                key={item}
                style={{
                  opacity: pillOpacity,
                  padding: '11px 22px',
                  borderRadius: 999,
                  backgroundColor: COLORS.surface,
                  border: `1px solid ${COLORS.borderGreen}`,
                  fontFamily: FONTS.sans,
                  fontSize: 18,
                  fontWeight: 600,
                  color: COLORS.greenDeep,
                  boxShadow: '0 6px 18px rgba(15, 23, 42, 0.05)',
                }}
              >
                {item}
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
};
