import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { BrowserStage } from '../components/BrowserStage';
import { COLORS, FONTS } from '../theme';

export const TeacherPreferencesScene: React.FC = () => {
  const frame = useCurrentFrame();
  const fadeOut = interpolate(frame, [456, 480], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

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
              alignItems: 'center',
              gap: 8,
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
            01 · FACULTY PREFERENCES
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
            Availability &amp; subject choices in seconds
          </h2>
        </div>

        <div
          style={{
            padding: '9px 16px',
            borderRadius: 12,
            backgroundColor: COLORS.surface,
            border: `1px solid ${COLORS.border}`,
            fontFamily: FONTS.sans,
            fontSize: 16,
            fontWeight: 600,
            color: COLORS.textSecondary,
          }}
        >
          Mon–Sat · 7:00 AM – 8:00 PM Window
        </div>
      </div>

      <BrowserStage
        url="planora.app/teacher/preferences"
        videoPath="captures/teacher-preferences.webm"
        tiltDirection="left"
        width={1408}
        height={834}
      />
    </AbsoluteFill>
  );
};
