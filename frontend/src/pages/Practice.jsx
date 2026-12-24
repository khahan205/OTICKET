import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';
import Img from '../components/Img.jsx';
import { fieldClass } from '../components/ui.js';
import { formatShortDate, posterSources } from '../format.js';
import { DIFFICULTY, formatDuration, GRADE_STYLE, practiceHistory } from '../lib/rush.js';
import { locale, tmap, tx } from '../i18n.jsx';

const STEPS = tmap([
  { icon: 'timer', title: 'Phòng chờ', text: 'Xếp hàng ảo như ngày mở bán thật, vị trí được chia ngẫu nhiên.' },
  { icon: 'target', title: 'Tranh ghế', text: 'Hàng nghìn người mua ảo giành ghế đẹp cùng lúc với bạn.' },
  { icon: 'user', title: 'Điền thông tin', text: 'Nhập thông tin người nhận vé trong thời gian giữ chỗ.' },
  { icon: 'check', title: 'Thanh toán', text: 'Hoàn tất trước khi hết giờ, có lúc cổng thanh toán sẽ quá tải.' },
]);

// Rush practice hub: pick (or search for) an event to rehearse a ticket rush on, plus the history of past runs.
export default function Practice() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const history = practiceHistory();

  useEffect(() => {
    const t = setTimeout(() => {
      api(`/events${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
        .then((d) => { setItems(d.items); setError(''); })
        .catch((e) => setError(e.message));
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q]);

  const wins = history.filter((h) => h.ok);
  const best = wins.length ? Math.min(...wins.map((h) => h.total)) : null;

  return (
    <div className="flex flex-col gap-8">
      <section className="overflow-hidden rounded-3xl bg-[#161616] text-white">
        <div className="px-6 py-8 sm:px-10" style={{ background: 'radial-gradient(90% 120% at 0% 0%, rgb(0 200 83 / 0.35), transparent 60%)' }}>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-soft">
            <Icon name="target" className="h-4 w-4" /> {tx('Chế độ luyện tập')}
          </p>
          <h1 className="mt-3 text-3xl font-bold sm:text-4xl">{tx('Luyện săn vé')}</h1>
          <p className="mt-2 max-w-2xl text-base text-neutral-300">
            {tx('Tập trước cho ngày mở bán: trải qua đúng các bước như mua vé thật, từ phòng chờ đến thanh toán, nhưng không mất tiền')}
            {tx('và không giữ ghế thật. Chọn một sự kiện bên dưới để bắt đầu.')}
          </p>
          <ol className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-2xl bg-white/5 p-4">
                <p className="flex items-center gap-2 font-semibold">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand text-sm font-bold text-ink">{i + 1}</span>
                  {s.title}
                </p>
                <p className="mt-2 text-sm text-neutral-300">{s.text}</p>
              </li>
            ))}
          </ol>
          {history.length > 0 && (
            <p className="mt-6 flex flex-wrap gap-x-6 gap-y-1 text-sm text-neutral-300">
              <span>{tx('Đã luyện')} <b className="text-white">{history.length}</b> {tx('lần')}</span>
              <span>{tx('Thành công')} <b className="text-white">{wins.length}</b> {tx('lần')}</span>
              {best != null && <span>{tx('Nhanh nhất')} <b className="text-white">{formatDuration(best)}</b></span>}
            </p>
          )}
        </div>
      </section>

      <section aria-labelledby="pick-h" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 id="pick-h" className="text-2xl font-bold">{tx('Chọn sự kiện để luyện')}</h2>
          <label className="relative w-full sm:w-96">
            <span className="sr-only">{tx('Tìm sự kiện')}</span>
            <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Tìm nghệ sĩ, sự kiện, địa điểm…')}
              className={`${fieldClass} pl-12`} />
          </label>
        </div>
        {error && <p role="alert" className="text-sm">{error}</p>}
        {!items && !error && <p className="text-sm text-muted dark:text-muted-night">{tx('Đang tải sự kiện…')}</p>}
        {items?.length === 0 && <p className="text-base text-muted dark:text-muted-night">{tx('Không tìm thấy sự kiện nào phù hợp với “')}{q}”.</p>}
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items?.map((e) => (
            <li key={e.id}>
              <Link to={`/luyen-san-ve/${e.slug}`}
                className="group flex h-full flex-col rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
                <div className="relative">
                  <Img key={e.slug} sources={posterSources(e)} seed={e.slug} className="h-44 rounded-2xl transition-transform duration-300 group-hover:scale-[1.02]" />
                  <span className="absolute bottom-3 right-3 flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-ink opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    <Icon name="target" className="h-4 w-4" /> {tx('Luyện ngay')}
                  </span>
                </div>
                <h3 className="mt-3 line-clamp-2 text-lg font-bold group-hover:underline">{e.title}</h3>
                <p className="text-sm text-muted dark:text-muted-night">{e.venue_name} · {formatShortDate(e.starts_at)}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {history.length > 0 && (
        <section aria-labelledby="hist-h" className="flex flex-col gap-3">
          <h2 id="hist-h" className="text-2xl font-bold">{tx('Lịch sử luyện tập')}</h2>
          <ul className="flex flex-col divide-y divide-neutral-200 rounded-2xl border border-neutral-200 bg-white dark:divide-night-line dark:border-night-line dark:bg-night-surface">
            {history.slice(0, 10).map((h) => (
              <li key={h.at} className="flex flex-wrap items-center gap-4 p-4">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg font-black ${GRADE_STYLE[h.grade] || GRADE_STYLE.F}`}>{h.grade}</span>
                <div className="min-w-0 flex-1">
                  <Link to={`/luyen-san-ve/${h.slug}`} className="line-clamp-1 font-semibold hover:underline">{h.title}</Link>
                  <p className="text-sm text-muted dark:text-muted-night">
                    {DIFFICULTY[h.difficulty]?.label} · {h.ok ? tx('{tickets} vé · {v1}', { tickets: h.tickets, v1: formatDuration(h.total) }) : tx(h.reason)}
                  </p>
                </div>
                <span className="text-sm text-muted dark:text-muted-night">{new Date(h.at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
