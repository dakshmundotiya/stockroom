import React, { useId } from 'react';
import { X } from 'lucide-react';
import useDialogA11y from '../../hooks/useDialogA11y';

/**
 * Stitch-inspired Modal Dialog Component
 * Level 4 Elevation, 12px rounded, backdrop scrim with focus trap, Escape handling, and focus restoration
 */
export const Modal = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
  closeOnEscape = true,
  className = '',
}) => {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useDialogA11y({ isOpen, onClose, closeOnEscape });

  if (!isOpen) return null;

  const sizeStyles = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop scrim with blur */}
      <div
        className="fixed inset-0 bg-[#1a1c19]/40 backdrop-blur-[2px] transition-opacity animate-in fade-in duration-200"
        onClick={closeOnBackdrop ? onClose : undefined}
        aria-hidden="true"
      />

      {/* Modal Dialog Window */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        aria-label={!title ? 'Dialog' : undefined}
        className={`
          relative w-full ${sizeStyles[size] || sizeStyles.md}
          bg-surface-container-lowest border border-border-default rounded-xl shadow-modal
          overflow-hidden z-10 transition-all animate-in zoom-in-95 duration-200 focus:outline-none
          ${className}
        `}
      >
        {/* Modal Header */}
        {(title || onClose) && (
          <div className="flex items-center justify-between px-5 py-4 border-b border-border-default">
            <div>
              {title && (
                <h3 id={titleId} className="font-headline-sm text-headline-sm text-on-surface font-semibold">
                  {title}
                </h3>
              )}
              {description && (
                <p id={descriptionId} className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                  {description}
                </p>
              )}
            </div>

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close dialog"
                className="p-1 rounded text-muted hover:text-on-surface hover:bg-surface-container-high transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-container"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto max-h-[calc(85vh-120px)]">
          {children}
        </div>

        {/* Modal Footer */}
        {footer && (
          <div className="px-5 py-3.5 border-t border-border-default bg-surface-recessed flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export default Modal;
