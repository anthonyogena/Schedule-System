// components/shared/ModeBadge.tsx
const modeStyles: Record<string, string> = {
  synchronous: 'bg-success-soft text-success border-success-border',
  laboratory: 'bg-info-soft text-info border-info-border',
  asynchronous: 'bg-warning-soft text-warning border-warning-border',
};

export function ModeBadge({
  mode,
}: {
  mode: 'sync' | 'lab' | 'async' | 'Synchronous' | 'Laboratory' | 'Asynchronous' | string | null | undefined;
}) {
  if (!mode) return null;
  const key = mode.toLowerCase();
  const className = modeStyles[key] || 'bg-surface-secondary text-text-tertiary border-border';
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide border ${className}`}>
      {mode.charAt(0).toUpperCase() + mode.slice(1)}
    </span>
  );
}
