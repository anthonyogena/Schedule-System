// components/shared/ConfirmDialog.tsx
import { useEffect, useId } from 'react';
import { X } from 'lucide-react';

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  onConfirm,
  onCancel,
}: {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4 ${
        isOpen ? '' : 'hidden'
      }`}
      onClick={onCancel}
    >
      <div
        role='dialog'
        aria-modal='true'
        aria-labelledby={titleId}
        className='flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-surface p-6 shadow-xl'
        onClick={(e) => e.stopPropagation()}
      >
        <div className='flex items-start justify-between gap-4'>
          <h2 id={titleId} className='text-h3 text-text-primary'>
            {title}
          </h2>
          <button
            type='button'
            onClick={onCancel}
            aria-label='Close dialog'
            className='-mr-2 -mt-2 shrink-0 rounded-full p-1.5 text-text-tertiary transition hover:bg-surface-secondary hover:text-text-primary'
          >
            <X size={16} />
          </button>
        </div>

        <p className='mt-2 overflow-y-auto text-body-sm text-text-secondary'>
          {message}
        </p>

        <div className='mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end'>
          <button
            type='button'
            onClick={onCancel}
            className='h-10 rounded-md border border-border bg-surface px-4 text-body-sm font-medium text-text-primary transition hover:bg-surface-secondary'
          >
            {cancelText}
          </button>
          <button
            type='button'
            onClick={onConfirm}
            className='h-10 rounded-md bg-apple-green-600 px-4 text-body-sm font-medium text-white shadow-sm transition hover:bg-apple-green-700'
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
