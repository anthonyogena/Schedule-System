import { loadFont as loadInter } from '@remotion/google-fonts/Inter';
import { loadFont as loadPlusJakartaSans } from '@remotion/google-fonts/PlusJakartaSans';

const { fontFamily: jakartaFamily } = loadPlusJakartaSans('normal', {
  weights: ['500', '600', '700', '800'],
  subsets: ['latin'],
});

const { fontFamily: interFamily } = loadInter('normal', {
  weights: ['400', '500', '600', '700'],
  subsets: ['latin'],
});

export const FONTS = {
  display: jakartaFamily,
  sans: interFamily,
} as const;

export const COLORS = {
  canvas: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceSubtle: '#F1F5F9',
  border: '#E2E8F0',
  borderGreen: '#CDE3D5',
  greenTint: '#F1F6F2',
  greenSoft: '#EAF1EC',
  greenPrimary: '#15803D',
  greenDeep: '#166534',
  greenBrand: '#1E6B47',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  amberBg: '#FEF3C7',
  amberText: '#92400E',
} as const;

export const VIDEO = {
  width: 1920,
  height: 1080,
  fps: 60,
  totalFrames: 2880,
} as const;

export const SCENES = {
  hook: { from: 0, durationInFrames: 360 }, // 0:00 - 0:06
  teacher: { from: 360, durationInFrames: 480 }, // 0:06 - 0:14
  deptHead: { from: 840, durationInFrames: 540 }, // 0:14 - 0:23
  registrarCsp: { from: 1380, durationInFrames: 600 }, // 0:23 - 0:33
  timetable: { from: 1980, durationInFrames: 540 }, // 0:33 - 0:42
  outro: { from: 2520, durationInFrames: 360 }, // 0:42 - 0:48
} as const;
