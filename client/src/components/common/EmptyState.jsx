import React from 'react';
import { PackageOpen } from 'lucide-react';

/**
 * Stitch-inspired Empty State Component
 */
export const EmptyState = ({
  icon: Icon = PackageOpen,
  title = 'No items found',
  description = 'There are no items to display at this time.',
  action,
  className = '',
}) => {
  return (
    <div className={`flex flex-col items-center justify-center p-8 text-center bg-surface-container-lowest rounded-lg border border-dashed border-border-default ${className}`}>
      <div className="w-12 h-12 rounded-full bg-surface-container-high flex items-center justify-center text-muted mb-3">
        <Icon className="w-6 h-6 stroke-[1.5]" />
      </div>
      <h4 className="font-headline-sm text-headline-sm text-on-surface font-semibold mb-1">
        {title}
      </h4>
      <p className="font-body-sm text-body-sm text-on-surface-variant max-w-sm mb-4">
        {description}
      </p>
      {action && <div>{action}</div>}
    </div>
  );
};

export default EmptyState;
