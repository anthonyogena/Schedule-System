import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '../../lib/cn';

type StatCardProps = {
  label: string;
  value: ReactNode;
  hint?: string;
  icon?: LucideIcon;
  className?: string;
  valueClassName?: string;
};

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  className,
  valueClassName,
}: StatCardProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-start gap-3.5 rounded-card border border-border bg-surface p-4 sm:p-5 shadow-[0_1px_2px_rgba(29,29,31,0.03)] transition-all duration-200 hover:-translate-y-0.5 hover:border-apple-green-200 hover:shadow-[0_6px_16px_rgba(29,29,31,0.06)]',
        className
      )}
    >
      {Icon && (
        <span className='grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-apple-green-100 bg-apple-green-50 text-apple-green-700'>
          <Icon size={18} strokeWidth={1.9} aria-hidden='true' />
        </span>
      )}
      <div className='min-w-0 flex-1'>
        <p className='truncate text-body-sm font-medium text-text-secondary'>
          {label}
        </p>
        <p
          title={typeof value === 'string' ? value : undefined}
          className={cn(
            'mt-0.5 text-numeric text-text-primary tabular-nums max-sm:text-h3',
            valueClassName
          )}
        >
          {value}
        </p>
        {hint && (
          <p className='mt-0.5 text-caption text-text-tertiary max-sm:hidden'>
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}
