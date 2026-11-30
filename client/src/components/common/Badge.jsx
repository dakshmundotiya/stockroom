import React from 'react';

/**
 * Stitch-inspired Status Badge & Tag Component
 * Variants: in-stock, low-stock, out-of-stock, neutral, primary
 */
export const Badge = ({
  children,
  variant = 'neutral',
  size = 'sm',
  dot = false,
  pill = true,
  className = '',
  ...props
}) => {
  const sizeStyles = {
    sm: 'h-5 px-2 text-label-sm gap-1.5',
    md: 'h-6 px-2.5 text-label-md gap-1.5',
  };

  const variantStyles = {
    'in-stock': 'bg-[#ebf3ee] text-[#24583e] border border-[#d8e8de]',
    'low-stock': 'bg-[#fdf4e7] text-[#c27803] border border-[#f9e2b8]',
    'out-of-stock': 'bg-[#fdece9] text-[#d33b27] border border-[#f9cbc3]',
    neutral: 'bg-surface-container text-on-surface-variant border border-border-default',
    primary: 'bg-primary-container text-white',
    secondary: 'bg-surface-container-high text-on-surface',
  };

  const dotColors = {
    'in-stock': 'bg-[#24583e]',
    'low-stock': 'bg-[#c27803]',
    'out-of-stock': 'bg-[#d33b27]',
    neutral: 'bg-muted',
    primary: 'bg-white',
    secondary: 'bg-on-surface-variant',
  };

  return (
    <span
      className={`
        inline-flex items-center font-medium select-none whitespace-nowrap
        ${pill ? 'rounded-full' : 'rounded'}
        ${sizeStyles[size] || sizeStyles.sm}
        ${variantStyles[variant] || variantStyles.neutral}
        ${className}
      `}
      {...props}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            dotColors[variant] || 'bg-current'
          }`}
        />
      )}
      <span>{children}</span>
    </span>
  );
};

export default Badge;
