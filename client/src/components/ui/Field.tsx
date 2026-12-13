import type {
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import { cn } from '../../lib/cn';
import { PasswordInput } from './PasswordInput';
import { Select, type SelectProps } from './Select';

export const inputClasses =
  'h-11 w-full rounded-control border border-border-control bg-surface px-3.5 text-body text-text-primary transition-colors placeholder:text-text-tertiary hover:border-text-tertiary aria-invalid:border-danger aria-invalid:focus-visible:outline-danger disabled:cursor-not-allowed disabled:bg-surface-secondary disabled:text-text-disabled';

function FieldMessage({
  id,
  error,
  hint,
}: {
  id: string;
  error?: string;
  hint?: string;
}) {
  if (error) {
    return (
      <p id={`${id}-error`} className='text-caption text-danger' role='alert'>
        {error}
      </p>
    );
  }

  if (hint) {
    return (
      <p id={`${id}-hint`} className='text-caption text-text-tertiary'>
        {hint}
      </p>
    );
  }

  return null;
}

function describedBy(id: string, error?: string, hint?: string) {
  return (
    [hint ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter(Boolean)
      .join(' ') || undefined
  );
}

function FieldLabel({
  htmlFor,
  children,
  required,
}: {
  htmlFor: string;
  children: ReactNode;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className='block text-body-sm font-medium text-text-primary'
    >
      {children}
      {required && (
        <span className='ml-0.5 text-danger' aria-hidden='true'>
          *
        </span>
      )}
    </label>
  );
}

type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> & {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
  trailing?: ReactNode;
};

export function TextField({
  id,
  label,
  hint,
  error,
  required,
  className,
  containerClassName,
  trailing,
  ...props
}: TextFieldProps) {
  const isPassword = props.type === 'password';

  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      <div className='relative'>
        {isPassword ? (
          <PasswordInput
            id={id}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(id, error, hint)}
            className={cn('h-11 text-body', className)}
            {...props}
          />
        ) : (
          <input
            id={id}
            required={required}
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy(id, error, hint)}
            className={cn(inputClasses, trailing ? 'pr-12' : undefined, className)}
            {...props}
          />
        )}
        {!isPassword && trailing && (
          <div className='absolute inset-y-0 right-1 flex items-center'>
            {trailing}
          </div>
        )}
      </div>
      <FieldMessage id={id} error={error} hint={hint} />
    </div>
  );
}

type SelectFieldProps = Omit<SelectProps, 'id'> & {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
};

export function SelectField({
  id,
  label,
  hint,
  error,
  required,
  className,
  containerClassName,
  children,
  ...props
}: SelectFieldProps) {
  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      <Select
        id={id}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={className}
        {...props}
      >
        {children}
      </Select>
      <FieldMessage id={id} error={error} hint={hint} />
    </div>
  );
}

type TextareaFieldProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> & {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  containerClassName?: string;
};

export function TextareaField({
  id,
  label,
  hint,
  error,
  required,
  className,
  containerClassName,
  rows = 4,
  ...props
}: TextareaFieldProps) {
  return (
    <div className={cn('space-y-1.5', containerClassName)}>
      <FieldLabel htmlFor={id} required={required}>
        {label}
      </FieldLabel>
      <textarea
        id={id}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, error, hint)}
        className={cn(inputClasses, 'h-auto min-h-24 py-3', className)}
        {...props}
      />
      <FieldMessage id={id} error={error} hint={hint} />
    </div>
  );
}

export function FormErrorSummary({
  message,
  className,
}: {
  message?: string;
  className?: string;
}) {
  if (!message) return null;

  return (
    <div
      role='alert'
      tabIndex={-1}
      className={cn(
        'rounded-control border border-danger-border bg-danger-soft px-3.5 py-3 text-body-sm text-danger',
        className
      )}
    >
      {message}
    </div>
  );
}
