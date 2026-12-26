import React, { useEffect, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';

/**
 * Vector SVG Barcode Renderer powered by JsBarcode.
 * Uses pure black bars on transparent/white background with proper quiet zone
 * so USB/Bluetooth laser & optical scanners read printed labels reliably.
 */
export const BarcodeSvg = ({
  value,
  format = 'EAN13',
  height = 42,
  width = 1.6,
  fontSize = 11,
  displayValue = true,
  margin = 6,
  className = '',
}) => {
  const svgRef = useRef(null);
  const [renderError, setRenderError] = useState(false);

  const normalizedValue = typeof value === 'string' ? value.trim() : '';
  const jsBarcodeFormat =
    format === 'EAN13' && /^\d{13}$/.test(normalizedValue) ? 'EAN13' : 'CODE128';

  useEffect(() => {
    const el = svgRef.current;
    if (!el || !normalizedValue) {
      setRenderError(false);
      return;
    }

    try {
      JsBarcode(el, normalizedValue, {
        format: jsBarcodeFormat,
        width,
        height,
        displayValue,
        font: 'monospace',
        fontSize,
        textMargin: 2,
        margin,
        background: '#ffffff',
        lineColor: '#000000',
        valid: () => {},
      });
      // Ensure SVG scales cleanly inside constrained label/card widths
      el.setAttribute('preserveAspectRatio', 'xMidYMid meet');
      el.style.maxWidth = '100%';
      el.style.height = 'auto';
      setRenderError(false);
    } catch {
      setRenderError(true);
    }
  }, [normalizedValue, jsBarcodeFormat, width, height, fontSize, displayValue, margin]);

  if (!normalizedValue) return null;

  if (renderError) {
    return (
      <div className={`text-[10px] font-mono text-error text-center px-1 ${className}`}>
        Invalid barcode: {normalizedValue}
      </div>
    );
  }

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label={`${jsBarcodeFormat} barcode ${normalizedValue}`}
      className={`block mx-auto max-w-full ${className}`}
    />
  );
};

export default BarcodeSvg;
