import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '../../lib/cn';

// House password field: standard input styling plus a show/hide toggle.
// Size-related classes (height/text size) are passed in via className.
export const PasswordInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className='relative'>
      <input
        {...props}
        ref={ref}
        type={visible ? 'text' : 'password'}
        className={cn(
          'w-full rounded-control border border-border-control bg-surface pl-3.5 pr-11 text-text-primary outline-none transition-colors placeholder:text-text-tertiary hover:border-text-tertiary focus:border-transparent focus:ring-2 focus:ring-apple-green-400 aria-invalid:border-danger disabled:cursor-not-allowed disabled:bg-surface-secondary disabled:text-text-disabled',
          className
        )}
      />
      <button
        type='button'
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        onClick={() => setVisible((current) => !current)}
        className='absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-control text-text-tertiary transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-apple-green-600'
      >
        {visible ? (
          <EyeOff size={16} aria-hidden='true' />
        ) : (
          <Eye size={16} aria-hidden='true' />
        )}
      </button>
    </div>
  );
});
PasswordInput.displayName = 'PasswordInput';
