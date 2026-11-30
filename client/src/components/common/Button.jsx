import React from 'react';
import { Loader2 } from 'lucide-react';

/**
 * Stitch-inspired Button Component
 * Variants: primary, secondary, outline, ghost, destructive
 * Sizes: sm (32px), md (36px), lg (40px)
 */
export const Button = React.forwardRef(({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled = false,
  iconLeft: IconLeft,
  iconRight: IconRight,
  className = '',
  type = 'button',
  ...props
}, ref) => {
  const baseStyles = 'inline-flex items-center justify-center font-medium transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-container/40 disabled:opacity-50 disabled:pointer-events-none rounded cursor-pointer';

  const sizeStyles = {
    sm: 'h-8 px-2.5 text-label-sm gap-1.5',
    md: 'h-9 px-3.5 text-label-md gap-2',
    lg: 'h-10 px-4 text-body-md gap-2',
  };

  const variantStyles = {
    // Primary forest green
    primary: 'bg-primary-container text-white hover:bg-primary-hover active:bg-primary-pressed shadow-xs',
    // Secondary light neutral surface
    secondary: 'bg-surface-container-high text-on-surface hover:bg-surface-container-highest active:bg-surface-dim shadow-xs',
    // Outline with 1px border
    outline: 'bg-surface-container-lowest text-on-surface border border-border-default hover:bg-surface-recessed hover:border-border-active shadow-xs',
    // Ghost with transparent background
    ghost: 'bg-transparent text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high',
    // Destructive muted crimson
    destructive: 'bg-error-container text-error hover:bg-error hover:text-white active:bg-error shadow-xs',
  };

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || isLoading}
      className={`${baseStyles} ${sizeStyles[size] || sizeStyles.md} ${variantStyles[variant] || variantStyles.primary} ${className}`}
      {...props}
    >
      {isLoading ? (
        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
      ) : IconLeft ? (
        <IconLeft className="w-4 h-4 shrink-0" />
      ) : null}

      <span>{children}</span>

      {!isLoading && IconRight && (
        <IconRight className="w-4 h-4 shrink-0" />
      )}
    </button>
  );
});

Button.displayName = 'Button';
export default Button;
