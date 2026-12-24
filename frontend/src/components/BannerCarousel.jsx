import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { bannerSources, formatDate } from '../format.js';
import Icon from './Icon.jsx';
import Img from './Img.jsx';
import { tx } from '../i18n.jsx';

const arrow = 'absolute top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur hover:bg-black/65 focus-visible:outline-2 focus-visible:outline-white md:flex';

// Homepage banner: 2 banners side by side (mobile: 1), auto-advances every 6 seconds, swipe / click the arrows to see more.
export default function BannerCarousel({ items }) {
  const track = useRef(null);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [paused, setPaused] = useState(false);

  const measure = useCallback(() => {
    const el = track.current;
    if (!el) return;
    setPages(Math.max(1, Math.round(el.scrollWidth / el.clientWidth)));
    setPage(Math.round(el.scrollLeft / el.clientWidth));
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, items.length]);

  const go = useCallback((p) => {
    const el = track.current;
    if (!el) return;
    const n = Math.max(1, Math.round(el.scrollWidth / el.clientWidth));
    el.scrollTo({ left: (((p % n) + n) % n) * el.clientWidth, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    if (pages < 2 || paused) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setInterval(() => go(page + 1), 6000);
    return () => clearInterval(t);
  }, [pages, paused, page, go]);

  if (!items.length) {
    return (
      <section aria-label={tx('Giới thiệu')} className="glow-bg flex aspect-[21/7] items-center rounded-3xl bg-ink px-10 text-white">
        <div>
          <h2 className="text-4xl font-extrabold">{tx('Chào mừng đến OTICKET')}</h2>
          <p className="mt-2 text-lg text-neutral-300">{tx('Sự kiện nổi bật sẽ xuất hiện ở đây.')}</p>
        </div>
      </section>
    );
  }

  return (
    <section aria-roledescription="carousel" aria-label={tx('Sự kiện nổi bật')} className="relative"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      {pages > 1 && (
        <>
          <button type="button" className={`${arrow} -left-3`} onClick={() => go(page - 1)} aria-label={tx('Banner trước')}><Icon name="left" /></button>
          <button type="button" className={`${arrow} -right-3`} onClick={() => go(page + 1)} aria-label="Banner sau"><Icon name="right" /></button>
        </>
      )}
      <div ref={track} onScroll={measure} className="no-scrollbar flex snap-x snap-mandatory gap-4 overflow-x-auto scroll-smooth">
        {items.map((ev, k) => (
          <div key={ev.id} role="group" aria-roledescription="slide" aria-label={tx('{v0} trên {length}: {title}', { v0: k + 1, length: items.length, title: ev.title })}
            className="relative aspect-video w-full shrink-0 snap-start overflow-hidden rounded-3xl border border-white/10 md:w-[calc(50%-0.5rem)]">
            <Img sources={bannerSources(ev)} seed={ev.slug} alt={`Banner ${ev.title}`} className="absolute inset-0 h-full w-full" />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent p-5 pt-16 text-white">
              <p className="line-clamp-1 text-lg font-bold">{ev.title}</p>
              <p className="text-sm text-neutral-200">{[formatDate(ev.starts_at), ev.venue_city].filter(Boolean).join(' · ')}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link to={`/su-kien/${ev.slug}`} className="flex h-10 items-center rounded-lg bg-white px-4 text-sm font-semibold text-ink hover:bg-neutral-200 focus-visible:outline-2 focus-visible:outline-brand">
                  {tx('Xem chi tiết')}
                </Link>
                <Link to={`/su-kien/${ev.slug}/xem-thu`} className="flex h-10 items-center gap-1.5 rounded-lg border border-white/40 bg-black/30 px-4 text-sm font-semibold hover:bg-black/50 focus-visible:outline-2 focus-visible:outline-white">
                  <Icon name="eye" className="h-5 w-5" /> {tx('Xem thử 3D')}
                </Link>
              </div>
            </div>
          </div>
        ))}
      </div>
      {pages > 1 && (
        <div className="mt-3 flex justify-center gap-2">
          {Array.from({ length: pages }, (_, k) => (
            <button key={k} type="button" onClick={() => go(k)} aria-label={`Trang banner ${k + 1}`} aria-current={k === page}
              className={`h-2 rounded-full transition-all ${k === page ? 'w-8 bg-brand' : 'w-4 bg-neutral-400/60 hover:bg-neutral-400'}`} />
          ))}
        </div>
      )}
    </section>
  );
}
