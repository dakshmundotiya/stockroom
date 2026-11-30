import React from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';

/**
 * Stitch-inspired Toast Notification Component
 */
export const Toast = ({
  id,
  type = 'info', // success, error, warning, info
  title,
  message,
  onDismiss,
}) => {
  const icons = {
    success: CheckCircle2,
    error: AlertCircle,
    warning: AlertTriangle,
    info: Info,
  };

  const Icon = icons[type] || Info;

  const typeStyles = {
    success: {
      border: 'border-l-4 border-l-primary-container',
      iconColor: 'text-primary-container',
    },
    error: {
      border: 'border-l-4 border-l-error',
      iconColor: 'text-error',
    },
    warning: {
      border: 'border-l-4 border-l-warning',
      iconColor: 'text-warning',
    },
    info: {
      border: 'border-l-4 border-l-muted',
      iconColor: 'text-muted',
    },
  };

  const currentType = typeStyles[type] || typeStyles.info;

  return (
    <div
      role="alert"
      className={`
        pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg
        bg-surface-container-lowest p-3.5 shadow-menu border border-border-default
        ${currentType.border}
        animate-in slide-in-from-bottom-2 duration-200
      `}
    >
      <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${currentType.iconColor}`} />

      <div className="flex-1 min-w-0">
        {title && (
          <h4 className="font-label-md text-label-md font-semibold text-on-surface">
            {title}
          </h4>
        )}
        {message && (
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            {message}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={() => onDismiss(id)}
        aria-label="Dismiss notification"
        className="shrink-0 p-1 rounded text-muted hover:text-on-surface hover:bg-surface-container-high transition-colors"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

export default Toast;
