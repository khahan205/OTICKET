import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDate, formatPrice, heroSources } from '../format.js';
import { ArrowPill, splitTitle } from './Display.jsx';
import Icon from './Icon.jsx';
import Img from './Img.jsx';
import { tx } from '../i18n.jsx';

const SLIDE_MS = 7000;
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const navBtn = 'flex h-10 w-10 items-center justify-center rounded-full border border-white/40 bg-[#28282a]/80 text-white transition hover:bg-white hover:text-black focus-visible:outline-2 focus-visible:outline-white';

// Stacked round badges + a pill, like a "trusted by" row
export function BadgeRow({ text, className = '' }) {
  const av = 'relative h-10 w-10 rounded-full border border-white/40 bg-[#28282a] p-[5px] transition duration-300';
  return (
    <div className={`group inline-flex items-center ${className}`}>
      {['ticket', 'mic', 'music'].map((icon, i) => (
        <span key={icon} className={`${av} ${i ? '-ml-4' : ''} ${i === 1 ? 'z-[2] group-hover:-translate-y-1' : i === 2 ? 'z-[4] group-hover:-translate-y-0.5' : 'z-[1] group-hover:-translate-y-0.5'}`}>
          <span className="flex h-full w-full items-center justify-center rounded-full bg-white text-[#111]"><Icon name={icon} className="h-3.5 w-3.5" /></span>
        </span>
      ))}
      <span className="relative z-[3] -ml-4 inline-flex h-10 items-center whitespace-nowrap rounded-full border border-white/40 bg-[#28282a] pl-7 pr-4 text-[0.8125rem] font-medium text-[#c4c2c3]">
        {text}
      </span>
    </div>
  );
}

// Number that counts up (ease-out) once the row scrolls into view
export function CountUp({ value, digits = 0, suffix = '', delay = 0 }) {
  const ref = useRef(null);
  const [shown, setShown] = useState(reduceMotion() ? value : 0);
  useEffect(() => {
    if (reduceMotion()) { setShown(value); return undefined; }
    let raf = 0;
    let timer = 0;
    const run = () => {
      timer = setTimeout(() => {
        const start = performance.now();
        const dur = 1500;
        const step = (now) => {
          const p = Math.min(1, (now - start) / dur);
          setShown(value * (1 - (1 - p) ** 3));
          if (p < 1) raf = requestAnimationFrame(step);
        };
        raf = requestAnimationFrame(step);
      }, delay);
    };
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { run(); io.disconnect(); } }, { threshold: 0.25 });
    if (ref.current) io.observe(ref.current);
    return () => { io.disconnect(); clearTimeout(timer); cancelAnimationFrame(raf); };
  }, [value, delay]);
  return <span ref={ref}>{shown.toFixed(digits)}{suffix}</span>;
}

// Homepage hero: one featured event at a time, centered over its photo like a product landing page.
// Badge row, dotted two-line headline, a short line, the glowing "Buy tickets" pill, and site stats along the bottom.
// Auto-advances; pauses on hover / focus.
export default function BannerCarousel({ items, stats = [] }) {
  const [k, setK] = useState(0);
  const [paused, setPaused] = useState(false);
  const n = items.length;
  const go = useCallback((d) => setK((c) => (((c + d) % n) + n) % n), [n]);

  useEffect(() => { if (k >= n) setK(0); }, [k, n]);
  useEffect(() => {
    if (n < 2 || paused || reduceMotion()) return undefined;
    const t = setTimeout(() => go(1), SLIDE_MS);
    return () => clearTimeout(t);
  }, [k, n, paused, go]);

  const ev = n ? items[Math.min(k, n - 1)] : null;
  const [bold, thin] = ev ? splitTitle(ev.title) : [tx('Chào mừng đến OTICKET'), ''];
  const long = Math.max(bold.length, thin.length) > 22;
  const line = 'block reveal [filter:none]';
  return (
    <section data-no-rv aria-roledescription="carousel" aria-label={tx('Sự kiện nổi bật')}
      className="full-bleed relative -mt-28 flex min-h-[64dvh] flex-col items-center overflow-hidden px-4 pb-6 pt-32 lg:-mt-6 lg:pt-14 text-white md:px-8"
      onPointerMove={(e) => {
        // move only the glow layer (a transform, no repaint)
        const spot = e.currentTarget.querySelector('.spotlight');
        if (!spot) return;
        const r = e.currentTarget.getBoundingClientRect();
        spot.style.setProperty('--mx', `${e.clientX - r.left}px`);
        spot.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      {/* Photo under a dark wash, melting into the black page at the top and bottom */}
      {ev && (
        <div className="fade-edges absolute inset-0" aria-hidden="true">
          <Img key={ev.slug} sources={heroSources(ev)} seed={ev.slug} alt="" className="fade-in kenburns h-full w-full" />
          <div className="absolute inset-0 bg-[#2a2a2e]/65" />
          {/* a deeper grey pool behind the centred text */}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_45%,rgb(24_24_27/0.6),transparent)]" />
          <div className="spotlight" />
        </div>
      )}

      <div key={ev?.id || 'empty'} role="group" aria-roledescription="slide"
        aria-label={ev ? tx('{v0} trên {length}: {title}', { v0: k + 1, length: n, title: ev.title }) : undefined}
        className="relative flex w-full max-w-[76rem] flex-1 flex-col items-center justify-center text-center">
        {ev && <div className="reveal mb-4" style={{ '--d': '0.05s' }}><BadgeRow className="bob" text={ev.headliner || tx('Đang mở bán')} /></div>}
        <h2 className={`font-dot max-w-full leading-[1.02] ${long ? 'text-[clamp(2.25rem,5vw,4.75rem)]' : 'text-[clamp(2.75rem,6.5vw,6.25rem)]'}`}>
          <span className={line} style={{ '--d': '0.12s' }}>{bold}</span>
          {thin && <span className={`${line} text-white/70`} style={{ '--d': '0.3s' }}>{thin}</span>}
        </h2>
        {ev && (
          <p className="reveal mt-4 max-w-[40rem] text-base leading-relaxed md:text-lg text-[#d0d0d0]/80" style={{ '--d': '0.28s' }}>
            {[ev.venue_name, ev.venue_city].filter(Boolean).join(', ')} · {formatDate(ev.starts_at)}
            {ev.min_price != null && <> · {tx('Vé từ {price}', { price: formatPrice(ev.min_price) })}</>}
          </p>
        )}
        {ev && (
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <ArrowPill to={`/su-kien/${ev.slug}`} solid className="reveal reveal-pulse" style={{ '--d': '0.4s' }}>{tx('Mua vé ngay')}</ArrowPill>
            <ArrowPill to={`/su-kien/${ev.slug}/xem-thu`} className="reveal" style={{ '--d': '0.48s' }}>{tx('Xem thử Seatmap 3D')}</ArrowPill>
          </div>
        )}
        {n > 1 && (
          <div className="reveal mt-4 flex items-center gap-3" style={{ '--d': '0.55s' }}>
            <button type="button" className={navBtn} onClick={() => go(-1)} aria-label={tx('Banner trước')}><Icon name="left" className="h-5 w-5" /></button>
            <div className="flex items-center gap-1.5">
              {items.map((e, i) => (
                <button key={e.id} type="button" onClick={() => setK(i)} aria-label={tx('Trang banner {v0}', { v0: i + 1 })} aria-current={i === k}
                  className="flex h-6 items-center focus-visible:outline-2 focus-visible:outline-white">
                  <span className={`block h-1.5 rounded-full transition-all ${i === k ? 'w-6 bg-white' : 'w-1.5 bg-white/35 hover:bg-white/60'}`} />
                </button>
              ))}
            </div>
            <button type="button" className={navBtn} onClick={() => go(1)} aria-label={tx('Banner sau')}><Icon name="right" className="h-5 w-5" /></button>
          </div>
        )}
      </div>

      {stats.length > 0 && (
        <dl className="relative mt-6 grid w-full max-w-[57.5rem] grid-cols-2 gap-x-3 gap-y-5 text-center md:grid-cols-4">
          {stats.map((s, i) => (
            <div key={s.label} className="reveal flex flex-col items-center gap-1" style={{ '--d': `${0.5 + i * 0.08}s` }}>
              <span className="font-dot text-xl leading-none" aria-hidden="true">{s.icon}</span>
              <dt className="order-3 text-[0.8125rem] text-[#8e8e8e]">{s.label}</dt>
              <dd className="order-2 text-[1.375rem] tabular-nums tracking-[-0.025em]">
                <CountUp value={s.value} digits={s.digits} suffix={s.suffix} delay={480 + i * 90} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
