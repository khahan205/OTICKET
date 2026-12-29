import { Link } from 'react-router-dom';
import { bannerSources, formatPrice, parseDT, posterSources } from '../format.js';
import { getLang, tx } from '../i18n.jsx';
import { Tilt } from './Concert.jsx';
import Icon from './Icon.jsx';
import Img from './Img.jsx';

const MONTHS_VI = ['TH1', 'TH2', 'TH3', 'TH4', 'TH5', 'TH6', 'TH7', 'TH8', 'TH9', 'TH10', 'TH11', 'TH12'];
const MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// Date block printed on a ticket stub: big day, month and year
export function StubDate({ at, className = '' }) {
  const d = parseDT(at);
  const months = getLang() === 'en' ? MONTHS_EN : MONTHS_VI;
  return (
    <div className={`flex w-14 shrink-0 flex-col items-center leading-none ${className}`}>
      <span className="font-display text-[2rem] leading-none">{String(d.getDate()).padStart(2, '0')}</span>
      <span className="mt-1 text-[0.7rem] font-bold tracking-[0.2em]">{months[d.getMonth()]}</span>
      <span className="text-[0.7rem] text-muted dark:text-muted-night">{d.getFullYear()}</span>
    </div>
  );
}

// Tear line with two round notches cut out of the card edges (the notches use the page background)
export function TearLine() {
  return (
    <div className="relative h-0" aria-hidden="true">
      <span className="page-bg absolute -left-3 top-0 h-6 w-6 -translate-y-1/2 rounded-full" />
      <span className="page-bg absolute -right-3 top-0 h-6 w-6 -translate-y-1/2 rounded-full" />
      <div className="perforation absolute inset-x-4 top-0 -translate-y-1/2 text-neutral-300 dark:text-night-line" />
    </div>
  );
}

// Event card shaped like a paper ticket: picture on top, perforation, stub with date / title / venue / price.
// compact: smaller text (suggestion rows); wide: 16:9 banner picture (homepage grids).
export default function EventCard({ event, compact = false, wide = false }) {
  const imgClass = wide ? 'aspect-video w-full' : compact ? 'h-36' : 'h-44';
  return (
    <Link to={`/su-kien/${event.slug}`}
      className="glow-hover group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
      <Tilt className="flex h-full flex-col rounded-2xl border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface">
        <div className="relative overflow-hidden rounded-t-2xl">
          <Img key={event.slug} sources={wide ? bannerSources(event) : posterSources(event)} seed={event.slug}
            className={`${imgClass} transition-transform duration-500 group-hover:scale-[1.04]`} />
          {event.ended ? (
            <span className="absolute right-3 top-3 rounded-lg bg-brand px-2.5 py-1 text-xs font-bold text-white">{tx('Đã diễn ra')}</span>
          ) : event.status === 'sold_out' && (
            <span className="absolute right-3 top-3 -rotate-6 rounded-md border-2 border-white bg-[#E53935] px-2.5 py-0.5 font-display text-sm tracking-wider text-white shadow">{tx('HẾT VÉ')}</span>
          )}
        </div>
        <TearLine />
        <div className="flex flex-1 items-stretch gap-3 p-3 pt-4">
          <StubDate at={event.starts_at} />
          <div className="w-px shrink-0 bg-neutral-200 dark:bg-night-line" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className={`line-clamp-2 font-bold leading-snug group-hover:underline ${compact ? 'text-base' : 'text-lg'}`}>{event.title}</h3>
            <p className="mt-0.5 flex items-center gap-1 truncate text-sm text-muted dark:text-muted-night">
              <Icon name="pin" className="h-4 w-4 shrink-0" />
              <span className="truncate">{compact ? event.venue_city : event.venue_name}</span>
            </p>
            {event.min_price != null && (
              <p className="mt-1 text-base font-semibold text-[#B00818] dark:text-brand-soft">{tx('Từ {price}', { price: formatPrice(event.min_price) })}</p>
            )}
          </div>
        </div>
      </Tilt>
    </Link>
  );
}
