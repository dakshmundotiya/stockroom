import React, { useId } from 'react';
import { X } from 'lucide-react';
import useDialogA11y from '../../hooks/useDialogA11y';

/**
 * Stitch-inspired Slide-over Drawer Component
 * Level 3 Elevation, right screen edge, 440px / 560px width with focus trap, Escape handling, and focus restoration
 */
export const Drawer = ({
  isOpen,
  onClose,
  title,
  subtitle,
  badge,
  children,
  footer,
  width = 'md', // sm: 380px, md: 440px, lg: 560px, xl: 680px
  closeOnEscape = true,
  className = '',
}) => {
  const titleId = useId();
  const subtitleId = useId();
  const dialogRef = useDialogA11y({ isOpen, onClose, closeOnEscape });

  if (!isOpen) return null;

  const widthStyles = {
    sm: 'sm:max-w-[380px]',
    md: 'sm:max-w-[440px]',
    lg: 'sm:max-w-[560px]',
    xl: 'sm:max-w-[680px]',
  };

  return (
    <div className="fixed inset-0 z-50 overflow-hidden">
      {/* Backdrop scrim */}
      <div
        className="fixed inset-0 bg-[#1a1c19]/30 backdrop-blur-[1px] transition-opacity animate-in fade-in duration-200"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="fixed inset-y-0 right-0 flex max-w-full pl-10">
        {/* Drawer Panel */}
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          aria-labelledby={title ? titleId : undefined}
          aria-describedby={subtitle ? subtitleId : undefined}
          aria-label={!title ? 'Side drawer' : undefined}
          className={`
            w-screen ${widthStyles[width] || widthStyles.md}
            bg-surface-container-lowest border-l border-border-default shadow-drawer
            flex flex-col animate-in slide-in-from-right duration-200 focus:outline-none
            ${className}
          `}
        >
          {/* Drawer Header */}
          <div className="flex items-start justify-between p-5 border-b border-border-default">
            <div className="flex flex-col gap-1 min-w-0 pr-2">
              <div className="flex items-center gap-2">
                {title && (
                  <h3 id={titleId} className="font-headline-sm text-headline-sm text-on-surface font-semibold truncate">
                    {title}
                  </h3>
                )}
                {badge}
              </div>
              {subtitle && (
                <p id={subtitleId} className="font-body-sm text-body-sm text-on-surface-variant">
                  {subtitle}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-surface-container-high border border-border-default text-label-sm text-muted font-mono font-medium">
                Esc
              </kbd>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="p-1 rounded text-muted hover:text-on-surface hover:bg-surface-container-high transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-container"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {children}
          </div>

          {/* Drawer Footer */}
          {footer && (
            <div className="p-4 border-t border-border-default bg-surface-recessed flex items-center justify-end gap-2">
              {footer}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Drawer;
