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

export const HookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Phase 1 (0 - 170): "Still building university timetables manually?"
  const hookExit = interpolate(frame, [145, 175], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const hookScale = interpolate(hookExit, [0, 1], [1, 0.94]);
  const hookOpacity = interpolate(hookExit, [0, 1], [1, 0]);

  const wordLines = [
    { text: 'Still building', delay: 8, muted: true },
    { text: 'university timetables', delay: 22, muted: false },
    { text: 'manually?', delay: 38, accent: true },
  ];

  // Phase 2 (170 - 360): "Meet Planora"
  const meetEnter = spring({
    frame: Math.max(0, frame - 172),
    fps,
    config: { damping: 16, stiffness: 100, mass: 0.9 },
  });
  const meetOpacity = interpolate(frame, [170, 194], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const meetY = interpolate(meetEnter, [0, 1], [38, 0]);
  const underlineWidth = interpolate(frame, [205, 250], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const pillOpacity = interpolate(frame, [235, 265], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const sceneFadeOut = interpolate(frame, [336, 360], [1, 0], {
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
        opacity: sceneFadeOut,
      }}
    >
      {/* Subtle Apple-Green Radial Glow */}
      <div
        style={{
          position: 'absolute',
          width: 960,
          height: 540,
          borderRadius: '50%',
          background:
            'radial-gradient(circle, rgba(22, 101, 52, 0.09) 0%, rgba(248, 250, 252, 0) 70%)',
          pointerEvents: 'none',
        }}
      />

      {/* Phase 1 */}
      {hookOpacity > 0.01 && (
        <div
          style={{
            position: 'absolute',
            textAlign: 'center',
            opacity: hookOpacity,
            transform: `scale(${hookScale})`,
            padding: '0 120px',
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              padding: '8px 18px',
              borderRadius: 999,
              backgroundColor: COLORS.surface,
              border: `1px solid ${COLORS.border}`,
              fontFamily: FONTS.sans,
              fontSize: 18,
              fontWeight: 600,
              color: COLORS.textSecondary,
              marginBottom: 32,
              opacity: interpolate(frame, [0, 16], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              }),
            }}
          >
            Spreadsheets · Room clashes · Endless emails
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {wordLines.map((line) => {
              const s = spring({
                frame: Math.max(0, frame - line.delay),
                fps,
                config: { damping: 18, stiffness: 120 },
              });
              const y = interpolate(s, [0, 1], [34, 0]);
              const op = interpolate(frame, [line.delay, line.delay + 12], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              });
              return (
                <div
                  key={line.text}
                  style={{
                    fontFamily: FONTS.display,
                    fontSize: 90,
                    fontWeight: 800,
                    lineHeight: 1.06,
                    letterSpacing: '-0.035em',
                    color: line.accent
                      ? COLORS.greenDeep
                      : line.muted
                        ? COLORS.textSecondary
                        : COLORS.textPrimary,
                    opacity: op,
                    transform: `translateY(${y}px)`,
                  }}
                >
                  {line.text}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Phase 2 */}
      {meetOpacity > 0.01 && (
        <div
          style={{
            position: 'absolute',
            textAlign: 'center',
            opacity: meetOpacity,
            transform: `translateY(${meetY}px)`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 28,
          }}
        >
          <PlanoraBadge scale={1.25} />

          <div
            style={{
              fontFamily: FONTS.display,
              fontSize: 104,
              fontWeight: 800,
              letterSpacing: '-0.04em',
              lineHeight: 1.04,
              color: COLORS.textPrimary,
            }}
          >
            Meet{' '}
            <span style={{ position: 'relative', display: 'inline-block', color: COLORS.greenDeep }}>
              Planora
              <span
                style={{
                  position: 'absolute',
                  left: 0,
                  bottom: 6,
                  height: 10,
                  width: `${underlineWidth}%`,
                  backgroundColor: 'rgba(21, 128, 61, 0.22)',
                  borderRadius: 999,
                  zIndex: -1,
                }}
              />
            </span>
          </div>

          <p
            style={{
              fontFamily: FONTS.sans,
              fontSize: 30,
              fontWeight: 500,
              color: COLORS.textSecondary,
              maxWidth: 940,
              lineHeight: 1.4,
              margin: 0,
              opacity: pillOpacity,
            }}
          >
            University faculty preferences, teaching load allocation, and conflict-free CSP
            timetabling in one unified workspace.
          </p>
        </div>
      )}
    </AbsoluteFill>
  );
};
