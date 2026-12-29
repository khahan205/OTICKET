import { useEffect } from 'react';

// Blocks that fade / rise into view: the direct parts of each section (heading, rows),
// and list items / grid cards one by one with a small stagger.
const SELECTOR = [
  'main section:not([data-no-rv]) > *:not(:has(li, .grid > *))',
  'main section:not([data-no-rv]) :is(ul, ol) > li:not(li li)',
  'main section:not([data-no-rv]) .grid > *:not(.grid .grid > *):not(li)',
].join(',');

// Watches the page for new content (data loads later, tab switches) and reveals it on scroll.
// key restarts the scan on route change; disabled pages (seat picking, checkout, admin) stay still.
export default function useScrollReveal(enabled, key) {
  useEffect(() => {
    if (!enabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const root = document.querySelector('main');
    if (!root) return undefined;
    const io = new IntersectionObserver((entries) => {
      let i = 0;
      for (const e of entries) {
        // also reveal blocks the page jumped past (anchor links, fast flicks) so nothing stays hidden above
        if (!e.isIntersecting && e.boundingClientRect.bottom > 0) continue;
        e.target.style.setProperty('--rv-d', `${Math.min(i++, 8) * 70}ms`);
        e.target.classList.add('rv-in');
        io.unobserve(e.target);
      }
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
    let frame = 0;
    const seen = new WeakSet(); // per run, so a restarted effect (route change, dev double-run) picks everything up again
    const scan = () => {
      frame = 0;
      root.querySelectorAll(SELECTOR).forEach((el) => {
        if (seen.has(el) || el.classList.contains('rv-in')) return;
        seen.add(el);
        el.classList.add('rv');
        io.observe(el);
      });
    };
    scan();
    // Rescan only when elements were added (ticking countdowns etc. replace text, not blocks), at most once a frame
    const mo = new MutationObserver((records) => {
      if (frame) return;
      if (records.some((r) => [...r.addedNodes].some((nd) => nd.nodeType === 1))) frame = requestAnimationFrame(scan);
    });
    mo.observe(root, { childList: true, subtree: true });
    return () => { mo.disconnect(); io.disconnect(); cancelAnimationFrame(frame); };
  }, [enabled, key]);
}
