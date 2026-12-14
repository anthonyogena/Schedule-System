import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { BrowserStage } from '../components/BrowserStage';
import { COLORS, FONTS } from '../theme';

const stats = [
  { label: 'Professors', target: 53 },
  { label: 'Subjects', target: 129 },
  { label: 'Sections', target: 105 },
  { label: 'Rooms', target: 62 },
];

const algorithms = ['Greedy', 'Backtracking', 'Min-Conflicts'];

export const RegistrarCspScene: React.FC = () => {
  const frame = useCurrentFrame();
  const fadeOut = interpolate(frame, [576, 600], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const activeAlg = frame < 200 ? 0 : frame < 400 ? 1 : 2;
  const counterProgress = interpolate(frame, [10, 75], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.canvas,
        padding: '28px 80px 36px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        opacity: fadeOut,
      }}
    >
      <div
        style={{
          width: 1312,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 24,
        }}
      >
        <div>
          <div
            style={{
              display: 'inline-flex',
              padding: '5px 14px',
              borderRadius: 999,
              backgroundColor: COLORS.greenSoft,
              border: `1px solid ${COLORS.borderGreen}`,
              color: COLORS.greenDeep,
              fontFamily: FONTS.sans,
              fontSize: 14,
              fontWeight: 700,
              marginBottom: 8,
            }}
          >
            03 · REGISTRAR CSP SOLVER
          </div>
          <h2
            style={{
              margin: 0,
              fontFamily: FONTS.display,
              fontSize: 38,
              fontWeight: 800,
              letterSpacing: '-0.03em',
              color: COLORS.textPrimary,
            }}
          >
            Campus-wide conflict-free generation
          </h2>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          {stats.map((s) => (
            <div
              key={s.label}
              style={{
                minWidth: 118,
                padding: '8px 14px',
                borderRadius: 14,
                backgroundColor: COLORS.surface,
                border: `1px solid ${COLORS.border}`,
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  fontFamily: FONTS.display,
                  fontSize: 26,
                  fontWeight: 800,
                  color: COLORS.greenDeep,
                  lineHeight: 1.1,
                }}
              >
                {Math.round(s.target * counterProgress)}
              </div>
              <div
                style={{
                  fontFamily: FONTS.sans,
                  fontSize: 12,
                  fontWeight: 600,
                  color: COLORS.textSecondary,
                }}
              >
                {s.label}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        {algorithms.map((alg, idx) => {
          const isCurrent = idx === activeAlg;
          return (
            <div
              key={alg}
              style={{
                padding: '6px 16px',
                borderRadius: 999,
                backgroundColor: isCurrent ? COLORS.greenDeep : COLORS.surface,
                border: `1px solid ${isCurrent ? COLORS.greenDeep : COLORS.border}`,
                color: isCurrent ? '#FFFFFF' : COLORS.textSecondary,
                fontFamily: FONTS.sans,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              {alg}
            </div>
          );
        })}
      </div>

      <BrowserStage
        url="planora.app/registrar/schedule-management"
        videoPath="captures/registrar-solver.webm"
        tiltDirection="center"
        width={1312}
        height={780}
      />
    </AbsoluteFill>
  );
};
