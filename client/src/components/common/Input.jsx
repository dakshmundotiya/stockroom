import React from 'react';

/**
 * Stitch-inspired Input Component
 * Supports iconLeft, iconRight/shortcut, label, helperText, and error
 */
export const Input = React.forwardRef(({
  label,
  helperText,
  error,
  iconLeft: IconLeft,
  shortcut,
  size = 'md',
  className = '',
  id,
  type = 'text',
  disabled = false,
  ...props
}, ref) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  const sizeStyles = {
    sm: 'h-8 text-body-sm px-2.5',
    md: 'h-9 text-body-md px-3',
    lg: 'h-10 text-body-lg px-3.5',
  };

  return (
    <div className="flex flex-col gap-1 w-full text-left">
      {label && (
        <label htmlFor={inputId} className="text-label-sm font-medium text-on-surface-variant select-none">
          {label}
        </label>
      )}

      <div className="relative flex items-center w-full">
        {IconLeft && (
          <div className="absolute left-2.5 flex items-center pointer-events-none text-muted">
            <IconLeft className="w-4 h-4 shrink-0" />
          </div>
        )}

        <input
          ref={ref}
          id={inputId}
          type={type}
          disabled={disabled}
          className={`
            w-full rounded bg-surface-container-lowest border transition-all text-on-surface placeholder:text-muted
            focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container
            disabled:opacity-50 disabled:bg-surface-recessed disabled:cursor-not-allowed
            ${IconLeft ? 'pl-8' : ''}
            ${shortcut ? 'pr-12' : ''}
            ${error ? 'border-error focus:border-error focus:ring-error/20' : 'border-border-default hover:border-border-active'}
            ${sizeStyles[size] || sizeStyles.md}
            ${className}
          `}
          {...props}
        />

        {shortcut && (
          <div className="absolute right-2 flex items-center pointer-events-none">
            <kbd className="px-1.5 py-0.5 rounded bg-surface-container-high border border-border-default text-label-sm text-muted font-mono font-medium">
              {shortcut}
            </kbd>
          </div>
        )}
      </div>

      {error ? (
        <span className="text-label-sm text-error mt-0.5">{error}</span>
      ) : helperText ? (
        <span className="text-label-sm text-muted mt-0.5">{helperText}</span>
      ) : null}
    </div>
  );
});

Input.displayName = 'Input';
export default Input;
