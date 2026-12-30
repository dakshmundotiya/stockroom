import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

// Global LIFO stack so nested dialogs (e.g. Modal over Drawer) keep scroll lock,
// Escape handling, and Tab trapping scoped strictly to the topmost open dialog.
const dialogStack = [];
let savedBodyOverflow = '';

const isElementVisible = (el) => {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0 || el.getClientRects().length > 0;
};

const getFocusableElements = (container) => {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && isElementVisible(el)
  );
};

/**
 * Shared accessibility hook for Modal and Drawer dialogs:
 * - Captures trigger element and restores focus on close (if still in DOM).
 * - Moves initial focus inside the dialog (`[data-autofocus]` -> first focusable -> container).
 * - Traps Tab / Shift+Tab strictly within the topmost open dialog.
 * - Handles Escape on the topmost open dialog without closing parent dialogs underneath.
 * - Locks body scroll once for the stack and restores it when the last dialog closes.
 */
export function useDialogA11y({ isOpen, onClose, closeOnEscape = true }) {
  const containerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const closeOnEscapeRef = useRef(closeOnEscape);
  const tokenRef = useRef({});

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closeOnEscapeRef.current = closeOnEscape;
  }, [closeOnEscape]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const token = tokenRef.current;
    const previousFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    if (dialogStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    dialogStack.push(token);

    const isTopmost = () => dialogStack[dialogStack.length - 1] === token;

    // Move initial focus inside dialog after paint
    const focusTimer = window.requestAnimationFrame(() => {
      if (!isTopmost()) return;
      const container = containerRef.current;
      if (!container) return;

      // Keep focus if user/autofocus already moved focus inside this dialog
      if (container.contains(document.activeElement) && document.activeElement !== document.body) {
        return;
      }

      const explicitTarget = container.querySelector('[data-autofocus]');
      if (explicitTarget instanceof HTMLElement && isElementVisible(explicitTarget) && !explicitTarget.disabled) {
        explicitTarget.focus();
        return;
      }

      const focusable = getFocusableElements(container);
      if (focusable.length > 0) {
        focusable[0].focus();
      } else {
        container.focus();
      }
    });

    const handleKeyDown = (e) => {
      if (!isTopmost()) return;

      if (e.key === 'Escape') {
        if (closeOnEscapeRef.current && typeof onCloseRef.current === 'function') {
          e.preventDefault();
          e.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (e.key !== 'Tab') return;

      const container = containerRef.current;
      if (!container) return;

      const focusable = getFocusableElements(container);
      if (focusable.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (!container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey && (active === first || active === container)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);

      const idx = dialogStack.indexOf(token);
      if (idx !== -1) {
        dialogStack.splice(idx, 1);
      }

      if (dialogStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow;
      }

      // Restore focus to the element that triggered this dialog
      if (previousFocused && previousFocused.isConnected && typeof previousFocused.focus === 'function') {
        window.requestAnimationFrame(() => {
          if (previousFocused.isConnected) {
            previousFocused.focus();
          }
        });
      }
    };
  }, [isOpen]);

  return containerRef;
}

export default useDialogA11y;
