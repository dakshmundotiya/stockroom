import React from 'react';

/**
 * Stitch-inspired Surface Card Component
 * Crisp 1px border (#E9E9E7), 8px corner radius, white surface
 */
export const Card = ({
  children,
  className = '',
  hoverable = false,
  ...props
}) => {
  return (
    <div
      className={`
        bg-surface-container-lowest border border-border-default rounded-lg
        ${hoverable ? 'hover:shadow-card hover:border-border-active transition-all' : 'shadow-xs'}
        ${className}
      `}
      {...props}
    >
      {children}
    </div>
  );
};

export const CardHeader = ({ children, className = '', ...props }) => (
  <div className={`p-4 border-b border-border-default flex items-center justify-between ${className}`} {...props}>
    {children}
  </div>
);

export const CardTitle = ({ children, className = '', ...props }) => (
  <h3 className={`font-headline-sm text-headline-sm text-on-surface font-semibold ${className}`} {...props}>
    {children}
  </h3>
);

export const CardDescription = ({ children, className = '', ...props }) => (
  <p className={`font-body-sm text-body-sm text-on-surface-variant mt-0.5 ${className}`} {...props}>
    {children}
  </p>
);

export const CardContent = ({ children, className = '', ...props }) => (
  <div className={`p-4 ${className}`} {...props}>
    {children}
  </div>
);

export const CardFooter = ({ children, className = '', ...props }) => (
  <div className={`p-4 border-t border-border-default bg-surface-recessed rounded-b-lg flex items-center justify-between ${className}`} {...props}>
    {children}
  </div>
);

Card.Header = CardHeader;
Card.Title = CardTitle;
Card.Description = CardDescription;
Card.Content = CardContent;
Card.Footer = CardFooter;

export default Card;
