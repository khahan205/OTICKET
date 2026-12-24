import { Link } from 'react-router-dom';
import { bannerSources, formatPrice, formatShortDate, posterSources } from '../format.js';
import Icon from './Icon.jsx';
import Img from './Img.jsx';
import { tx } from '../i18n.jsx';

const ddmm = (s) => { const [, m, d] = s.slice(0, 10).split('-'); return `${d}/${m}`; };

// Event card. compact: small style for "More from this organizer" / "You may also like" (city • date).
// wide: 16:9 landscape image (the event banner) for the homepage event grids.
export default function EventCard({ event, compact = false, wide = false }) {
  const imgClass = wide ? 'aspect-video w-full' : compact ? 'h-36' : 'h-44';
  return (
    <Link to={`/su-kien/${event.slug}`}
      className="group flex flex-col rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
      <div className="relative">
        <Img key={event.slug} sources={wide ? bannerSources(event) : posterSources(event)} seed={event.slug}
          className={`${imgClass} rounded-2xl transition-transform duration-300 group-hover:scale-[1.02]`} />
        {!compact && (
          <span className="absolute left-3 top-3 rounded-lg bg-ink px-2.5 py-1 text-xs font-bold text-white">{ddmm(event.starts_at)}</span>
        )}
        {event.ended ? (
          <span className="absolute right-3 top-3 rounded-lg bg-brand px-2.5 py-1 text-xs font-bold text-ink">{tx('Đã diễn ra')}</span>
        ) : event.status === 'sold_out' && (
          <span className="absolute right-3 top-3 rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-ink">{tx('HẾT VÉ')}</span>
        )}
      </div>
      <h3 className={`mt-3 line-clamp-2 font-bold group-hover:underline ${compact ? 'text-base' : 'text-lg'}`}>{event.title}</h3>
      {!compact && <p className="text-sm text-muted dark:text-muted-night">{event.venue_name}</p>}
      {event.min_price != null && (
        <p className="mt-1 text-base font-semibold text-[#007A33] dark:text-brand-soft">{tx('Từ')} {formatPrice(event.min_price)}</p>
      )}
      {compact && (
        <p className="mt-1 flex items-center gap-1 text-sm text-muted dark:text-muted-night">
          <Icon name="pin" className="h-4 w-4 shrink-0" /> {event.venue_city} • {formatShortDate(event.starts_at)}
        </p>
      )}
    </Link>
  );
}
