import { cn } from '../../lib/cn';

type BrandMarkProps = {
  className?: string;
  size?: 'sm' | 'md' | 'lg';
};

const sizeMap = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
  lg: 'h-9 w-9',
};

export function BrandMark({ className, size = 'md' }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn(sizeMap[size], 'shrink-0', className)}
    >
      <rect width="32" height="32" rx="8" fill="#1e6b47" />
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
}
