import React from 'react';
import { COLORS, FONTS } from '../theme';

type PlanoraMarkProps = {
  size?: number;
};

export const PlanoraMark: React.FC<PlanoraMarkProps> = ({ size = 48 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    fill="none"
    style={{ flexShrink: 0 }}
  >
    <rect width="32" height="32" rx="8" fill={COLORS.greenBrand} />
    <rect
      x="7"
      y="8"
      width="18"
      height="16"
      rx="2.5"
      stroke="#FFFFFF"
      strokeWidth="2"
    />
    <path d="M7 13H25" stroke="#FFFFFF" strokeWidth="2" />
    <path d="M13 13V24" stroke="#FFFFFF" strokeWidth="1.75" />
    <path d="M19 13V24" stroke="#FFFFFF" strokeWidth="1.75" />
    <rect x="14.5" y="15.5" width="3" height="3" rx="0.75" fill="#FFFFFF" />
  </svg>
);

export const PlanoraBadge: React.FC<{ scale?: number }> = ({ scale = 1 }) => (
  <div
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 14 * scale,
      padding: `${12 * scale}px ${22 * scale}px`,
      borderRadius: 999,
      backgroundColor: COLORS.surface,
      border: `1.5px solid ${COLORS.borderGreen}`,
      boxShadow: '0 12px 32px rgba(22, 101, 52, 0.10)',
    }}
  >
    <PlanoraMark size={38 * scale} />
    <span
      style={{
        fontFamily: FONTS.display,
        fontWeight: 700,
        fontSize: 28 * scale,
        letterSpacing: '-0.025em',
        color: COLORS.textPrimary,
      }}
    >
      Planora
    </span>
  </div>
);
