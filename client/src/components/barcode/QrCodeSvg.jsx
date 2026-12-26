import React from 'react';
import { QRCodeSVG } from 'qrcode.react';

/**
 * Crisp inline vector SVG QR code component.
 * Encodes only safe non-sensitive lookup URLs / product codes (never MongoDB _id or cost data).
 */
export const QrCodeSvg = ({ value, size = 72, className = '', title = 'Product QR Code' }) => {
  if (!value) return null;

  return (
    <div className={`inline-flex items-center justify-center bg-white p-1 rounded ${className}`}>
      <QRCodeSVG
        value={String(value)}
        size={size}
        level="M"
        fgColor="#000000"
        bgColor="#FFFFFF"
        includeMargin={false}
        title={title}
      />
    </div>
  );
};

export default QrCodeSvg;
