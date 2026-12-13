import { useState } from 'react';
import { X } from 'lucide-react';
import { Alert, IconButton } from '../ui';
import { cn } from '../../lib/cn';

type DesktopRecommendedBannerProps = {
  storageKey?: string;
  message?: string;
  className?: string;
};

export function DesktopRecommendedBanner({
  storageKey = 'desktop-recommended-dismissed',
  message = 'Best viewed on desktop for full editing & imports. You can still browse records below on mobile.',
  className,
}: DesktopRecommendedBannerProps) {
  const [dismissed, setDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem(storageKey) === 'true';
    } catch {
      return false;
    }
  });

  if (dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(storageKey, 'true');
    } catch {
      // Ignore storage errors in restricted browsing contexts.
    }
  };

  return (
    <div className={cn('md:hidden', className)}>
      <Alert
        tone='info'
        title='Best viewed on desktop'
        action={
          <IconButton
            label='Dismiss notice'
            size='sm'
            onClick={handleDismiss}
          >
            <X size={16} aria-hidden='true' />
          </IconButton>
        }
      >
        {message}
      </Alert>
    </div>
  );
}
