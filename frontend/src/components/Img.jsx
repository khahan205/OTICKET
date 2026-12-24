import { useState } from 'react';
import { DEFAULT_EVENT_IMAGE } from '../format.js';

// Per-event gradient color, based on a seed string (slug)
function angleOf(seed) {
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

// Try each image path in turn; if none loads, show a green gradient background.
// Use key={...} at the call site when the image list changes.
export default function Img({ sources = [], seed = '', alt = '', className = '' }) {
  const list = sources.filter(Boolean);
  const [i, setI] = useState(0);
  const url = list[i];

  if (!url) {
    return (
      <div
        className={`relative overflow-hidden ${className}`}
        style={{ background: `linear-gradient(${angleOf(seed)}deg, #00C853, #06361d 62%, #121212)` }}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
      />
    );
  }
  return (
    <div className={`relative overflow-hidden bg-neutral-200 dark:bg-night-line ${className}`}>
      <img src={url} alt={alt} loading="lazy" onError={() => setI((n) => n + 1)}
        className={`absolute inset-0 h-full w-full object-cover ${url === DEFAULT_EVENT_IMAGE ? '[image-rendering:pixelated]' : ''}`} />
    </div>
  );
}
