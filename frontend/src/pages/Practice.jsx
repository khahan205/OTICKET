import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { BadgeRow, CountUp } from '../components/BannerCarousel.jsx';
import { ArrowPill, SectionHeader } from '../components/Display.jsx';
import Icon from '../components/Icon.jsx';
import Img from '../components/Img.jsx';
import { STAGE_IMAGE, formatShortDate, posterSources } from '../format.js';
import { DIFFICULTY, formatDuration, GRADE_STYLE, practiceHistory } from '../lib/rush.js';
import { locale, tmap, tx } from '../i18n.jsx';
import { VinylLoader } from '../components/Concert.jsx';

const STEPS = tmap([
  { icon: 'timer', title: 'Phòng chờ', text: 'Xếp hàng ảo như ngày mở bán thật, vị trí được chia ngẫu nhiên.' },
  { icon: 'target', title: 'Tranh ghế', text: 'Hàng nghìn người mua ảo giành ghế đẹp cùng lúc với bạn.' },
  { icon: 'user', title: 'Điền thông tin', text: 'Nhập thông tin người nhận vé trong thời gian giữ chỗ.' },
  { icon: 'check', title: 'Thanh toán', text: 'Hoàn tất trước khi hết giờ, có lúc cổng thanh toán sẽ quá tải.' },
]);
const GLOWS = ['glow-a', 'glow-b', 'glow-c', 'glow-d'];

// Full-screen hero in the same style as the homepage: photo with a slow zoom, pointer light,
// badge row, dotted headline, glowing call to action and the player's own stats counting up at the bottom.
function Hero({ history, eventCount }) {
  const spot = useRef(null);
  const wins = history.filter((h) => h.ok);
  const best = wins.length ? Math.min(...wins.map((h) => h.total)) : null;
  const stats = [
    { icon: '#', value: history.length, label: tx('Lần luyện tập') },
    { icon: '%', value: history.length ? Math.round((wins.length / history.length) * 100) : 0, suffix: '%', label: tx('Tỉ lệ thành công') },
    { icon: '<', value: best != null ? Math.round(best) : 0, label: tx('Nhanh nhất (giây)') },
    { icon: '*', value: eventCount, label: tx('Sự kiện để luyện') },
  ];
  return (
    <section data-no-rv aria-labelledby="practice-title"
      className="full-bleed relative -mt-28 flex min-h-[100dvh] flex-col items-center overflow-hidden px-4 pb-8 pt-36 lg:-mt-6 lg:pt-16 text-white md:px-8"
      onPointerMove={(e) => {
        if (!spot.current) return;
        const r = e.currentTarget.getBoundingClientRect();
        spot.current.style.setProperty('--mx', `${e.clientX - r.left}px`);
        spot.current.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}>
      <div className="fade-edges absolute inset-0" aria-hidden="true">
        <img src={STAGE_IMAGE} alt="" className="kenburns h-full w-full object-cover" />
        <div className="absolute inset-0 bg-[#2a2a2e]/65" />
        {/* a deeper grey pool behind the centred text */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_45%,rgb(24_24_27/0.6),transparent)]" />
        <div ref={spot} className="spotlight" />
      </div>
      <div className="relative flex w-full max-w-[76rem] flex-1 flex-col items-center justify-center text-center">
        <div className="reveal mb-6" style={{ '--d': '0.05s' }}><BadgeRow className="bob" text={tx('Chế độ luyện tập')} /></div>
        <h1 id="practice-title" className="font-dot text-[clamp(3.25rem,9.5vw,9rem)] leading-[1.08]">
          <span className="reveal block [filter:none]" style={{ '--d': '0.12s' }}>{tx('Luyện săn vé')}</span>
          <span className="reveal block text-white/70 [filter:none]" style={{ '--d': '0.3s' }}>{tx('Trước ngày mở bán')}</span>
        </h1>
        <p className="reveal mt-6 max-w-[36rem] text-[1.0625rem] leading-relaxed text-[#d0d0d0]/80" style={{ '--d': '0.28s' }}>
          {tx('Trải qua đúng các bước như mua vé thật, từ phòng chờ đến thanh toán, nhưng không mất tiền và không giữ ghế thật.')}
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ArrowPill href="#chon-su-kien" solid className="reveal reveal-pulse" style={{ '--d': '0.4s' }}>{tx('Chọn sự kiện để luyện')}</ArrowPill>
          {history.length > 0 && <ArrowPill href="#lich-su" className="reveal" style={{ '--d': '0.48s' }}>{tx('Xem lịch sử')}</ArrowPill>}
        </div>
      </div>
      <dl className="relative mt-10 grid w-full max-w-[57.5rem] grid-cols-2 gap-x-3 gap-y-5 text-center md:grid-cols-4">
        {stats.map((s, i) => (
          <div key={s.label} className="reveal flex flex-col items-center gap-1" style={{ '--d': `${0.5 + i * 0.08}s` }}>
            <span className="font-dot text-[2rem] leading-none" aria-hidden="true">{s.icon}</span>
            <dt className="order-3 text-[0.8125rem] text-[#8e8e8e]">{s.label}</dt>
            <dd className="order-2 text-[1.625rem] tabular-nums tracking-[-0.025em]">
              <CountUp value={s.value} digits={s.digits} suffix={s.suffix} delay={480 + i * 90} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Rush practice hub: past runs first, how a run works, then pick (or search for) an event to rehearse on
export default function Practice() {
  const [q, setQ] = useState('');
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [total, setTotal] = useState(0);
  const history = practiceHistory();

  useEffect(() => {
    const t = setTimeout(() => {
      api(`/events${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`)
        .then((d) => { setItems(d.items); setError(''); if (!q.trim()) setTotal(d.items.length); })
        .catch((e) => setError(e.message));
    }, q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q]);

  const search = (
    <label className="relative w-full shrink-0 sm:w-80">
      <span className="sr-only">{tx('Tìm sự kiện')}</span>
      <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 opacity-60" />
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Tìm nghệ sĩ, sự kiện, địa điểm…')}
        className="h-11 w-full rounded-md border-[1.5px] border-current/40 bg-transparent pl-12 pr-4 text-sm outline-none placeholder:text-current placeholder:opacity-50 focus-visible:border-current" />
    </label>
  );

  return (
    <div className="sec-counter flex flex-col gap-24">
      <Hero history={history} eventCount={total} />

      {history.length > 0 && (
        <section id="lich-su" aria-labelledby="hist-h" className="scroll-mt-24">
          <SectionHeader id="hist-h" kicker={tx('Kết quả của bạn')} title={tx('Lịch sử')} thin={tx('Luyện tập')} />
          <ul className="flex flex-col gap-3">
            {history.slice(0, 10).map((h) => (
              <li key={h.at}>
                <Link to={`/luyen-san-ve/${h.slug}`}
                  className="glow-hover flex flex-wrap items-center gap-4 rounded-2xl border border-neutral-200 bg-white p-4 focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface">
                  <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-xl font-black ${GRADE_STYLE[h.grade] || GRADE_STYLE.F}`}>{h.grade}</span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 font-semibold">{h.title}</p>
                    <p className="text-sm text-muted dark:text-muted-night">
                      {DIFFICULTY[h.difficulty]?.label} · {h.ok ? tx('{tickets} vé · {v1}', { tickets: h.tickets, v1: formatDuration(h.total) }) : tx(h.reason)}
                    </p>
                  </div>
                  <span className="text-sm tabular-nums text-muted dark:text-muted-night">{new Date(h.at).toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}</span>
                  <span className="hidden h-10 items-center rounded-md border-[1.5px] border-current/50 px-3 text-sm font-medium sm:inline-flex">{tx('Luyện lại')}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="steps-h">
        <SectionHeader id="steps-h" kicker={tx('Một lượt luyện')} title={tx('Bốn bước')} thin={tx('Như ngày thật')} />
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className={`glow-wrap ${GLOWS[i]}`}>
              <div className="glow-halo" aria-hidden="true" />
              <div className="glow-card flex h-full min-h-64 flex-col justify-between gap-8 p-7 text-white">
                <div className="flex items-start justify-between">
                  <Icon name={s.icon} className="h-8 w-8 text-white/90 [stroke-width:2.5]" />
                  <span className="outline-num on-dark font-heading text-5xl leading-none" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                </div>
                <div>
                  <h3 className="mb-2 text-xl font-medium tracking-[-0.025em]">{s.title}</h3>
                  <p className="text-sm leading-relaxed text-[#9ca3af]">{s.text}</p>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section id="chon-su-kien" aria-labelledby="pick-h" className="scroll-mt-24">
        <SectionHeader id="pick-h" kicker={tx('Bắt đầu')} title={tx('Chọn sự kiện')} thin={tx('Để luyện')} action={search} />
        {error && <p role="alert" className="text-sm">{error}</p>}
        {!items && !error && <VinylLoader label={tx('Đang tải sự kiện…')} />}
        {items?.length === 0 && <p className="text-base text-muted dark:text-muted-night">{tx('Không tìm thấy sự kiện nào phù hợp với “')}{q}”.</p>}
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items?.map((e) => (
            <li key={e.id}>
              <Link to={`/luyen-san-ve/${e.slug}`}
                className="glow-hover group flex h-full flex-col rounded-2xl border border-neutral-200 bg-white p-2.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface">
                <div className="relative overflow-hidden rounded-xl">
                  <Img key={e.slug} sources={posterSources(e)} seed={e.slug} className="h-44 transition-transform duration-500 group-hover:scale-105" />
                  <span className="absolute bottom-3 right-3 flex translate-y-2 items-center gap-1.5 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-black opacity-0 shadow-[0_0_18px_rgb(255_255_255/0.35)] transition duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
                    <Icon name="target" className="h-4 w-4" /> {tx('Luyện ngay')}
                  </span>
                </div>
                <h3 className="mt-3 line-clamp-2 px-1 text-lg font-semibold">{e.title}</h3>
                <p className="px-1 pb-1 text-sm text-muted dark:text-muted-night">{e.venue_name} · {formatShortDate(e.starts_at)}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
