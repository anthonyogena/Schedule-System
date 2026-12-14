import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { cn } from '../../lib/cn';

type PageHeaderProps = {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: string;
  actions?: ReactNode;
  backTo?: string;
  backLabel?: string;
  children?: ReactNode;
  className?: string;
};

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  backTo,
  backLabel = 'Back',
  children,
  className,
}: PageHeaderProps) {
  return (
    <header className={cn('space-y-4 border-b border-border-light pb-5', className)}>
      <div className='flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between'>
        <div className='min-w-0 space-y-1'>
          {backTo && (
            <Link
              to={backTo}
              className='inline-flex min-h-9 items-center gap-1.5 rounded-control text-body-sm font-medium text-apple-green-700 transition-colors hover:text-apple-green-800'
            >
              <ArrowLeft size={16} aria-hidden='true' />
              {backLabel}
            </Link>
          )}
          <div className='flex flex-wrap items-center gap-2.5'>
            <h1 className='font-display text-h1 text-text-primary sm:text-display tracking-[-0.02em]'>
              {title}
            </h1>
            {eyebrow && (
              <span className='inline-flex items-center rounded-md border border-apple-green-200 bg-apple-green-50 px-2 py-0.5 text-xs font-medium text-apple-green-800'>
                {eyebrow}
              </span>
            )}
          </div>
          {description && (
            <p className='max-w-2xl text-body-sm sm:text-body text-text-secondary'>
              {description}
            </p>
          )}
        </div>
        {actions && (
          <div className='flex flex-wrap items-center gap-2 sm:justify-end'>
            {actions}
          </div>
        )}
      </div>
      {children}
    </header>
  );
}
