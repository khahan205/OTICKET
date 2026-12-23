import { useEffect, useState } from 'react';

// Countdown from the number of seconds returned by the server; updates every second. Returns the seconds left.
export default function useCountdown(initialSeconds) {
  const [state, setState] = useState({ from: initialSeconds, left: initialSeconds ?? 0 });

  // The initial seconds just changed (e.g. order data just loaded): update right in this render,
  // to avoid one frame showing 0 seconds (the checkout page used to flash "hold time expired").
  let left = state.left;
  if (state.from !== initialSeconds) {
    left = initialSeconds ?? 0;
    setState({ from: initialSeconds, left });
  }

  useEffect(() => {
    if (initialSeconds == null) return undefined;
    const end = Date.now() + initialSeconds * 1000;
    const t = setInterval(() => {
      setState((s) => ({ ...s, left: Math.max(0, Math.round((end - Date.now()) / 1000)) }));
    }, 1000);
    return () => clearInterval(t);
  }, [initialSeconds]);

  return left;
}
