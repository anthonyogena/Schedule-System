// components/shared/ConfirmDialog.tsx
import { ConfirmDialog as UiConfirmDialog } from '../ui/Modal';

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  tone,
  onConfirm,
  onCancel,
}: {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: 'danger' | 'primary';
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const resolvedTone =
    tone ?? (/delete|remove|clear|reject/i.test(confirmText) ? 'danger' : 'primary');

  return (
    <UiConfirmDialog
      open={isOpen}
      onClose={onCancel}
      onConfirm={onConfirm}
      title={title}
      description={message}
      confirmLabel={confirmText}
      cancelLabel={cancelText}
      tone={resolvedTone}
    />
  );
}
