import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { ArrowPill, InfoLines, splitTitle } from '../components/Display.jsx';
import Icon from '../components/Icon.jsx';
import { COVER_IMAGE, formatDate } from '../format.js';
import { tx } from '../i18n.jsx';

// Cover page shown first when someone opens the site: a full-screen festival poster.
// Brand on the top left, search on the top right, a heavy + thin headline with a short pitch and
// "Buy tickets now" on the left, the next featured show and its date on the right.
// "Buy tickets now" (or a search) opens the main site.
export default function Cover({ onEnter }) {
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [next, setNext] = useState(null);

  useEffect(() => {
    api('/events/home').then((d) => {
      // The soonest featured show that has its own artwork (falls back to any hot event)
      const pool = [...(d.special || []), ...(d.hot || [])];
      setNext(pool.filter((e) => e.poster_url).sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1))[0] || pool[0] || null);
    }).catch(() => {});
  }, []);

  const enter = (to = '/') => { onEnter(); navigate(to); };
  const search = (e) => {
    e.preventDefault();
    const term = q.trim();
    enter(term ? `/?q=${encodeURIComponent(term)}` : '/');
  };

  return (
    <div className="site relative flex min-h-screen flex-col overflow-hidden bg-ink text-white">
      <img src={COVER_IMAGE} alt="" className="absolute inset-0 h-full w-full object-cover" aria-hidden="true" />
      {/* Grey overlay over the whole photo so the white text stands out, a little deeper behind the headline on the left */}
      <div className="absolute inset-0 bg-[#2a2a2e]/60" aria-hidden="true" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#1f1f22]/70 via-[#1f1f22]/30 to-transparent" aria-hidden="true" />

      <header className="relative flex items-center justify-between gap-4 px-6 pt-8 sm:px-[6%] sm:pt-10">
        <p className="text-lg font-medium text-white/70 sm:text-xl">OTICKET<span className="hidden sm:inline"> Music Concert</span></p>
        <form onSubmit={search} role="search" className="relative w-48 sm:w-64">
          <label htmlFor="cover-search" className="sr-only">{tx('Tìm nghệ sĩ, sự kiện, địa điểm...')}</label>
          <input id="cover-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Tìm kiếm')}
            className="h-11 w-full rounded-full border border-white/40 bg-[#28282a]/80 pl-5 pr-11 text-sm text-white outline-none placeholder:text-[#c8c8c8] focus-visible:border-white" />
          <button type="submit" aria-label={tx('Tìm kiếm')} className="absolute right-3 top-1/2 -translate-y-1/2">
            <Icon name="search" className="h-5 w-5 [stroke-width:2.5] text-[#c8c8c8]" />
          </button>
        </form>
      </header>

      <main className="relative flex flex-1 items-center">
        <div className="grid w-full items-end gap-12 px-6 py-12 sm:pl-[13%] sm:pr-0 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="max-w-2xl">
            <h1>
              <span className="mb-3 block text-lg font-medium text-white/70 sm:text-xl">{tx('Music Concert')}</span>
              <span className="font-dot block text-8xl leading-[0.95] sm:text-9xl lg:text-[10rem]">
                <span className="dt-line block">Concert</span>
                <span className="dt-line block text-white/55">{tx('Live Music')}</span>
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-white/85">
              {tx('Săn vé concert, festival và fan meeting chính chủ. Xem trước góc nhìn 3D từ đúng chỗ ngồi của bạn trước khi mua vé.')}
            </p>
            <ArrowPill solid onClick={() => enter('/')} className="mt-8">{tx('Mua vé ngay')}</ArrowPill>
          </div>
          {next && (
            <InfoLines className="-mr-6 min-w-72 text-white sm:mr-0 lg:mb-4"
              items={[
                { label: tx('Sự kiện'), value: splitTitle(next.title)[0] },
                { label: tx('Ngày diễn'), value: `${formatDate(next.starts_at)} · ${next.venue_city || ''}`.replace(/ · $/, '') },
              ]} />
          )}
        </div>
      </main>
    </div>
  );
}
