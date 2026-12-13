// components/shared/SlideOverDrawer.tsx
import { useEffect } from 'react';

export function SlideOverDrawer({
  isOpen,
  onClose,
  children,
}: {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4' onClick={onClose}>
      <div
        className='flex w-full max-w-lg max-h-[90vh] flex-col overflow-hidden rounded-panel border border-border bg-surface shadow-overlay'
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}
