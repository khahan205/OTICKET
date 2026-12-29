import { useState } from 'react';
import { DEFAULT_EVENT_IMAGE } from '../format.js';

// Per-event gradient color, based on a seed string (slug)
function angleOf(seed) {
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

// Try each image path in turn; if none loads, show a red gradient background.
// Use key={...} at the call site when the image list changes.
// position: CSS object-position, to show a different part of the same picture (e.g. strips cut from one photo)
export default function Img({ sources = [], seed = '', alt = '', className = '', position }) {
  const list = sources.filter(Boolean);
  const [i, setI] = useState(0);
  const url = list[i];

  if (!url) {
    return (
      <div
        className={`relative overflow-hidden ${className}`}
        style={{ background: `linear-gradient(${angleOf(seed)}deg, #E20A21, #3A0509 62%, #161618)` }}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
      />
    );
  }
  return (
    <div className={`relative overflow-hidden bg-neutral-200 dark:bg-night-line ${className}`}>
      <img src={url} alt={alt} loading="lazy" onError={() => setI((n) => n + 1)} style={position ? { objectPosition: position } : undefined}
        className={`absolute inset-0 h-full w-full object-cover ${url === DEFAULT_EVENT_IMAGE ? '[image-rendering:pixelated]' : ''}`} />
    </div>
  );
}
