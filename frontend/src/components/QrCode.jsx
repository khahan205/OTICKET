import { useMemo } from 'react';
import QRCode from 'qrcode';

// QR code drawn as SVG (no image, no canvas needed). value = ticket code.
export default function QrCode({ value, label, size = 176 }) {
  const { n, path } = useMemo(() => {
    const m = QRCode.create(value, { errorCorrectionLevel: 'M' }).modules;
    const quiet = 4; // white quiet zone around the code is required for scanners to read it
    let d = '';
    for (let y = 0; y < m.size; y += 1) {
      for (let x = 0; x < m.size; x += 1) if (m.get(y, x)) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    }
    return { n: m.size + quiet * 2, path: d };
  }, [value]);

  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} role="img" aria-label={label}
      shapeRendering="crispEdges" className="rounded-lg">
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#121212" />
    </svg>
  );
}
