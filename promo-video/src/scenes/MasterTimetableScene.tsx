import React from 'react';
import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { BrowserStage } from '../components/BrowserStage';
import { COLORS, FONTS } from '../theme';

export const MasterTimetableScene: React.FC = () => {
  const frame = useCurrentFrame();
  const fadeOut = interpolate(frame, [516, 540], [1, 0], {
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
            04 · INTERACTIVE MASTER TIMETABLE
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
            Every section, professor &amp; room at a glance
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
            color: COLORS.greenDeep,
          }}
        >
          Mon–Sat · 7:00 AM – 8:00 PM Grid
        </div>
      </div>

      <BrowserStage
        url="planora.app/registrar/schedules"
        videoPath="captures/registrar-timetable.webm"
        tiltDirection="center"
        width={1408}
        height={834}
      />
    </AbsoluteFill>
  );
};
