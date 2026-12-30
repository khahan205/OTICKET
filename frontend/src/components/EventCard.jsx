import { Link } from 'react-router-dom';
import { bannerSources, formatPrice, parseDT, posterSources } from '../format.js';
import { getLang, tx } from '../i18n.jsx';
import Icon from './Icon.jsx';
import Img from './Img.jsx';
import { cardShell, photoBadge } from './ui.js';

const MONTHS_VI = ['TH1', 'TH2', 'TH3', 'TH4', 'TH5', 'TH6', 'TH7', 'TH8', 'TH9', 'TH10', 'TH11', 'TH12'];
const MONTHS_EN = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

// Date block: big day in the dotted face, month and year under it
export function StubDate({ at, className = '' }) {
  const d = parseDT(at);
  const months = getLang() === 'en' ? MONTHS_EN : MONTHS_VI;
  return (
    <div className={`flex w-14 shrink-0 flex-col items-center leading-none ${className}`}>
      <span className="font-dot text-[2.25rem] leading-none">{String(d.getDate()).padStart(2, '0')}</span>
      <span className="mt-1 text-[0.7rem] font-semibold tracking-[0.2em]">{months[d.getMonth()]}</span>
      <span className="text-[0.7rem] text-muted dark:text-muted-night">{d.getFullYear()}</span>
    </div>
  );
}

// Event card: picture inset at the top, then date / title / venue / price.
// compact: smaller text (suggestion rows); wide: 16:9 banner picture (homepage grids).
export default function EventCard({ event, compact = false, wide = false }) {
  const imgClass = wide ? 'aspect-video w-full' : compact ? 'h-36 w-full' : 'h-44 w-full';
  return (
    <Link to={`/su-kien/${event.slug}`} className={cardShell}>
      <div className="relative overflow-hidden rounded-[1.25rem]">
        <Img key={event.slug} sources={wide ? bannerSources(event) : posterSources(event)} seed={event.slug}
          className={`${imgClass} transition-transform duration-500 group-hover:scale-[1.04]`} />
        {event.ended ? (
          <span className={`${photoBadge} absolute right-3 top-3`}>{tx('Đã diễn ra')}</span>
        ) : event.status === 'sold_out' && (
          <span className={`${photoBadge} absolute right-3 top-3`}>{tx('HẾT VÉ')}</span>
        )}
      </div>
      <div className="flex flex-1 items-stretch gap-3 px-1.5 pb-1.5 pt-4">
        <StubDate at={event.starts_at} />
        <div className="w-px shrink-0 bg-black/10 dark:bg-white/10" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 className={`line-clamp-2 font-semibold leading-snug group-hover:underline ${compact ? 'text-base' : 'text-lg'}`}>{event.title}</h3>
          <p className="mt-0.5 flex items-center gap-1 truncate text-sm text-muted dark:text-muted-night">
            <Icon name="pin" className="h-4 w-4 shrink-0" />
            <span className="truncate">{compact ? event.venue_city : event.venue_name}</span>
          </p>
          {event.min_price != null && (
            <p className="mt-1 text-base font-semibold">{tx('Từ {price}', { price: formatPrice(event.min_price) })}</p>
          )}
        </div>
      </div>
    </Link>
  );
}
