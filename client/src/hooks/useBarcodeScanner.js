import { useEffect, useRef } from 'react';

/**
 * USB / Bluetooth HID Keyboard-Emulating Barcode Scanner Hook.
 *
 * Detects rapid consecutive keystrokes (default <= 60ms between chars) ending in Enter,
 * while ignoring ordinary human typing and editable inputs (unless opted in via
 * `data-barcode-input="true"`). Includes a duplicate-scan debounce window (default 300ms)
 * to prevent accidental double-reads from scanner trigger bounce.
 */
export const useBarcodeScanner = ({
  onScan,
  enabled = true,
  maxInterKeyMs = 60,
  idleResetMs = 120,
  minLength = 4,
  duplicateWindowMs = 300,
}) => {
  const onScanRef = useRef(onScan);
  const bufferRef = useRef('');
  const lastKeyTimeRef = useRef(0);
  const idleTimerRef = useRef(null);
  const lastScanRef = useRef({ code: '', at: 0 });

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return undefined;

    const resetBuffer = () => {
      bufferRef.current = '';
      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    const handleKeyDown = (e) => {
      // Skip modifier combos (Ctrl+K, Cmd+C, Alt+Tab, etc.)
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const target = e.target;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        target?.isContentEditable ||
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select';
      const isScannerInput = target?.dataset?.barcodeInput === 'true';

      // Ignore regular form fields so typing discounts/notes/customer names never triggers scans
      if (isEditable && !isScannerInput) {
        resetBuffer();
        return;
      }

      const now = Date.now();
      const gap = lastKeyTimeRef.current ? now - lastKeyTimeRef.current : 0;

      if (e.key === 'Enter') {
        const scanned = bufferRef.current.trim();
        resetBuffer();
        lastKeyTimeRef.current = 0;

        if (scanned.length >= minLength && gap <= maxInterKeyMs * 2) {
          e.preventDefault();
          const last = lastScanRef.current;
          if (last.code === scanned && now - last.at < duplicateWindowMs) {
            return; // Debounce accidental trigger bounce
          }
          lastScanRef.current = { code: scanned, at: now };
          if (typeof onScanRef.current === 'function') {
            onScanRef.current(scanned);
          }
        }
        return;
      }

      // Only buffer printable single characters
      if (e.key.length === 1) {
        if (bufferRef.current.length > 0 && gap > maxInterKeyMs) {
          bufferRef.current = '';
        }
        bufferRef.current += e.key;
        lastKeyTimeRef.current = now;

        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        idleTimerRef.current = setTimeout(() => {
          bufferRef.current = '';
        }, idleResetMs);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      resetBuffer();
    };
  }, [enabled, maxInterKeyMs, idleResetMs, minLength, duplicateWindowMs]);
};

export default useBarcodeScanner;
