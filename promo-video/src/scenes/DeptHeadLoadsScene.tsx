import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { BrowserStage } from '../components/BrowserStage';
import { COLORS, FONTS } from '../theme';

const steps = [
  'Step 1 · Review Preferences',
  'Step 2 · Smart Load Match',
  'Step 3 · Submit to Registrar',
];

export const DeptHeadLoadsScene: React.FC = () => {
  const frame = useCurrentFrame();
  const fadeOut = interpolate(frame, [516, 540], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const activeStep = frame < 180 ? 0 : frame < 360 ? 1 : 2;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.canvas,
        padding: '36px 80px 44px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'space-between',
        opacity: fadeOut,
      }}
    >
      <div
        style={{
          width: 1408,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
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
              marginBottom: 10,
            }}
          >
            02 · DEPARTMENT HEAD WORKFLOW
          </div>
          <h2
            style={{
              margin: 0,
              fontFamily: FONTS.display,
              fontSize: 40,
              fontWeight: 800,
              letterSpacing: '-0.03em',
              color: COLORS.textPrimary,
            }}
          >
            Qualified faculty &amp; curriculum coverage
          </h2>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {steps.map((label, idx) => {
            const isActive = idx === activeStep;
            return (
              <div
                key={label}
                style={{
                  padding: '8px 15px',
                  borderRadius: 999,
                  backgroundColor: isActive ? COLORS.greenDeep : COLORS.surface,
                  border: `1px solid ${isActive ? COLORS.greenDeep : COLORS.border}`,
                  color: isActive ? '#FFFFFF' : COLORS.textSecondary,
                  fontFamily: FONTS.sans,
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                {label}
              </div>
            );
          })}
        </div>
      </div>

      <BrowserStage
        url="planora.app/department-head/assignments"
        videoPath="captures/dept-head-loads.webm"
        tiltDirection="right"
        width={1408}
        height={834}
      />
    </AbsoluteFill>
  );
};
