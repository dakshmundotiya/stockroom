import React from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Stitch-inspired Select Dropdown Component
 */
export const Select = React.forwardRef(({
  label,
  helperText,
  error,
  options = [],
  children,
  size = 'md',
  className = '',
  style,
  id,
  disabled = false,
  ...props
}, ref) => {
  const selectId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  const sizeStyles = {
    sm: 'h-8 text-body-sm pl-2.5 pr-8',
    md: 'h-9 text-body-md pl-3 pr-9',
    lg: 'h-10 text-body-lg pl-3.5 pr-10',
  };

  return (
    <div className="flex flex-col gap-1 w-full text-left">
      {label && (
        <label htmlFor={selectId} className="text-label-sm font-medium text-on-surface-variant select-none">
          {label}
        </label>
      )}

      <div className="relative flex items-center w-full">
        <select
          ref={ref}
          id={selectId}
          disabled={disabled}
          style={{
            WebkitAppearance: 'none',
            MozAppearance: 'none',
            appearance: 'none',
            backgroundImage: 'none',
            ...style,
          }}
          className={`
            stockroom-select w-full appearance-none whitespace-nowrap rounded bg-surface-container-lowest border transition-all text-on-surface cursor-pointer
            focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container
            disabled:opacity-50 disabled:bg-surface-recessed disabled:cursor-not-allowed
            ${error ? 'border-error focus:border-error focus:ring-error/20' : 'border-border-default hover:border-border-active'}
            ${sizeStyles[size] || sizeStyles.md}
            ${className}
          `}
          {...props}
        >
          {options.length > 0
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>

        <div className="absolute right-2.5 pointer-events-none text-muted">
          <ChevronDown className="w-4 h-4 shrink-0" />
        </div>
      </div>

      {error ? (
        <span className="text-label-sm text-error mt-0.5">{error}</span>
      ) : helperText ? (
        <span className="text-label-sm text-muted mt-0.5">{helperText}</span>
      ) : null}
    </div>
  );
});

Select.displayName = 'Select';
export default Select;
