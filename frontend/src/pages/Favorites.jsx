import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import EventCard from '../components/EventCard.jsx';
import { tx } from '../i18n.jsx';
import { VinylLoader } from '../components/Concert.jsx';

// Favorite events: saved with the heart button on the event page
export default function Favorites() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/favorites').then(setItems).catch((e) => setError(e.message)); }, []);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="font-dot text-5xl leading-none md:text-6xl">{tx('Sự kiện quan tâm')}</h1>
      {error && <p role="alert" className="text-sm">{error}</p>}
      {!items && !error && <VinylLoader label={tx('Đang tải…')} />}
      {items?.length === 0 && (
        <p className="text-base text-muted dark:text-muted-night">
          {tx('Bạn chưa lưu sự kiện nào. Bấm biểu tượng trái tim trên trang sự kiện để lưu lại.')} <Link to="/" className="font-semibold underline">{tx('Khám phá sự kiện')}</Link>
        </p>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4">
        {items?.map((e) => <EventCard key={e.id} event={e} compact wide />)}
      </div>
    </div>
  );
}
