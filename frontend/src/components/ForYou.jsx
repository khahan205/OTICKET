import { useEffect, useState } from 'react';
import EventCard from './EventCard.jsx';
import Icon from './Icon.jsx';
import { reasonText, recommendations } from '../lib/jx.js';

// Personal suggestions from the Java recommender. Returns null while loading;
// [] or the fallback list when the Java service is not available.
export function useRecommendations({ exclude = '', limit = 8, fallback = null } = {}) {
  const [items, setItems] = useState(null);
  useEffect(() => {
    let live = true;
    setItems(null);
    recommendations({ exclude, limit })
      .then((list) => { if (live) setItems(list); })
      .catch(() => { if (live) setItems((fallback || []).map((event) => ({ event, reason: null }))); });
    return () => { live = false; };
    // fallback is a fresh array on every render of the parent; the event key is enough
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exclude, limit]);
  return items;
}

// Grid of event cards, each with a short "why" line under it
export function ForYouGrid({ items, wide = false }) {
  return (
    <ul className="grid grid-cols-2 gap-x-5 gap-y-8 md:grid-cols-4">
      {items.map(({ event, reason }) => {
        const why = reasonText(reason);
        return (
          <li key={event.id} className="flex flex-col gap-2">
            <EventCard event={event} compact wide={wide} />
            {why && (
              <p className="flex items-start gap-1.5 px-1 text-xs font-semibold text-muted dark:text-muted-night">
                <Icon name="sparkle" className="mt-px h-3.5 w-3.5 shrink-0 text-[#00A844] dark:text-brand" />
                <span className="line-clamp-2">{why}</span>
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
