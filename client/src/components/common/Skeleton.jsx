import React from 'react';

/**
 * Stitch-inspired Skeleton Loading Placeholder
 */
export const Skeleton = ({
  className = '',
  variant = 'rectangular', // text, circular, rectangular
  width,
  height,
  ...props
}) => {
  const variantStyles = {
    text: 'h-4 rounded',
    circular: 'rounded-full',
    rectangular: 'rounded',
  };

  return (
    <div
      className={`
        animate-pulse bg-surface-container-high
        ${variantStyles[variant] || variantStyles.rectangular}
        ${className}
      `}
      style={{
        width: width,
        height: height,
      }}
      {...props}
    />
  );
};

export const TableRowSkeleton = ({ columns = 5 }) => (
  <tr className="h-11 border-b border-border-default animate-pulse">
    {Array.from({ length: columns }).map((_, i) => (
      <td key={i} className="px-3.5 py-2">
        <div className="h-4 bg-surface-container-high rounded w-3/4" />
      </td>
    ))}
  </tr>
);

export const CardSkeleton = () => (
  <div className="bg-surface-container-lowest border border-border-default rounded-lg p-4 space-y-3 animate-pulse">
    <div className="h-4 bg-surface-container-high rounded w-1/3" />
    <div className="h-8 bg-surface-container-high rounded w-1/2" />
    <div className="h-3 bg-surface-container-high rounded w-2/3" />
  </div>
);

export default Skeleton;
