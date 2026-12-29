import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import BannerCarousel from '../components/BannerCarousel.jsx';
import RibbonShowcase from '../components/RibbonShowcase.jsx';
import AboutSection from './About.jsx';
import BlogCard, { BLOG_LABEL } from '../components/BlogCard.jsx';
import EventCard, { StubDate, TearLine } from '../components/EventCard.jsx';
import { ForYouGrid, useRecommendations } from '../components/ForYou.jsx';
import { Equalizer, FlipCountdown, Tilt, VinylLoader } from '../components/Concert.jsx';
import MembershipCard from '../components/MembershipCard.jsx';
import Icon from '../components/Icon.jsx';
import { ArrowPill, DisplayTitle, SectionHeader } from '../components/Display.jsx';
import Img from '../components/Img.jsx';
import {
  CROWD_IMAGE, artistSources, bannerSources, formatDateTime, formatPrice, formatShortDate, posterSources,
} from '../format.js';
import { tx } from '../i18n.jsx';

// The 3D stage hero needs three.js, so it is loaded on its own after the page shows

const accent = 'text-brand dark:text-brand-soft';
const sel = 'h-12 rounded-xl border border-neutral-300 bg-white px-4 text-sm focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface';
const EMPTY = { hot: [], upcoming: [], newest: [], special: [], trending: [], resale: [], categories: [], stars: [], memberships: [], blog: [] };
const blogPill = (on) => `h-10 shrink-0 rounded-full px-5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-white ${
  on ? 'bg-[#28282a] text-white dark:bg-white dark:text-black dark:shadow-[0_0_18px_rgb(255_255_255/0.25)]'
    : 'border border-black/15 bg-white text-[#2e2e2e] hover:border-black/40 dark:border-white/25 dark:bg-[#28282a] dark:text-[#c4c2c3] dark:hover:text-white'}`;

// ---------- Shared building blocks ----------

// Section title: poster headline, "See all" button, a rule and the section number
function SectionHead({ id, kicker, title, thin, more }) {
  return <SectionHeader id={id} kicker={kicker} title={title} thin={thin} more={more} />;
}

// Horizontally scrolling card row, with arrow buttons on desktop
function Rail({ label, children }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ start: true, end: true });
  const check = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const start = el.scrollLeft < 8;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
    setEdge((p) => (p.start === start && p.end === end ? p : { start, end }));
  }, []);
  useEffect(() => { check(); }); // recompute when the content changes (tab switch...); setEdge changes nothing if the value is the same
  useEffect(() => {
    const ro = new ResizeObserver(check);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [check]);
  const move = (d) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  const btn = 'absolute top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-brand md:flex';
  return (
    <div className="relative">
      {!edge.start && <button type="button" onClick={() => move(-1)} aria-label={tx('Cuộn {label} sang trái', { label })} className={`${btn} -left-4`}><Icon name="left" /></button>}
      <ul ref={ref} onScroll={check} aria-label={label} className="no-scrollbar flex snap-x gap-4 overflow-x-auto scroll-smooth pb-1">
        {children}
      </ul>
      {!edge.end && <button type="button" onClick={() => move(1)} aria-label={tx('Cuộn {label} sang phải', { label })} className={`${btn} -right-4`}><Icon name="right" /></button>}
    </div>
  );
}

// Portrait poster card (Opening soon / Just on sale / Special events)
function PosterCard({ event, badge, live = false }) {
  return (
    <li className="w-44 shrink-0 snap-start py-2 sm:w-52">
      <Link to={`/su-kien/${event.slug}`} className="glow-hover group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
        <Tilt className="rounded-2xl border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface">
          <div className="relative overflow-hidden rounded-t-2xl">
            <Img sources={posterSources(event)} seed={event.slug} alt="" className="aspect-[3/4] w-full transition-transform duration-500 group-hover:scale-105" />
            {badge && (
              <span className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-brand px-3 py-1 text-xs font-extrabold text-white shadow-lg">
                {live ? <Equalizer className="h-3" /> : '✦'} {badge}
              </span>
            )}
          </div>
          <TearLine />
          <div className="flex items-center gap-2 p-2.5 pt-3.5">
            <StubDate at={live ? event.starts_at : event.sale_starts_at} className="w-11 scale-90" />
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-bold leading-snug group-hover:underline">{event.title}</p>
              <p className="truncate text-xs text-muted dark:text-muted-night">
                {live ? `${event.venue_city} • ${formatShortDate(event.starts_at)}` : tx('Mở bán {v0}', { v0: formatDateTime(event.sale_starts_at) })}
              </p>
            </div>
          </div>
        </Tilt>
      </Link>
    </li>
  );
}

// ---------- Homepage sections ----------

function SaleTabs({ upcoming, newest }) {
  const [tab, setTab] = useState(upcoming.length ? 'upcoming' : 'newest');
  const items = tab === 'upcoming' ? upcoming : newest;
  if (!upcoming.length && !newest.length) return null;
  const pill = (on) => `h-10 rounded-full px-5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-white ${
    on ? 'bg-[#28282a] text-white dark:bg-white dark:text-black dark:shadow-[0_0_18px_rgb(255_255_255/0.25)]'
    : 'border border-black/15 bg-white text-[#2e2e2e] hover:border-black/40 dark:border-white/25 dark:bg-[#28282a] dark:text-[#c4c2c3] dark:hover:text-white'}`;
  const next = upcoming.filter((e) => e.sale_starts_at).sort((a, b) => (a.sale_starts_at < b.sale_starts_at ? -1 : 1))[0];
  return (
    <section aria-labelledby="mo-ban">
      <SectionHead id="mo-ban" kicker={tx('Săn vé')} title={tx('Lịch mở bán')} thin={tx('Sắp tới & mới nhất')} />
      {next && tab === 'upcoming' && (
        <Link to={`/su-kien/${next.slug}`}
          className="mb-5 flex flex-wrap items-center justify-between gap-5 rounded-2xl bg-[#161618] p-5 text-white ring-1 ring-white/10 hover:ring-brand/60 focus-visible:outline-2 focus-visible:outline-brand">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.25em] text-brand-soft">{tx('Đợt mở bán tiếp theo')}</p>
            <p className="mt-1 line-clamp-2 text-xl font-extrabold leading-snug">{next.title}</p>
            <p className="text-sm text-neutral-400">{formatDateTime(next.sale_starts_at)}</p>
          </div>
          <FlipCountdown to={next.sale_starts_at} />
        </Link>
      )}
      <div className="mb-4 flex gap-2" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'upcoming'} onClick={() => setTab('upcoming')} className={pill(tab === 'upcoming')}>{tx('Sắp mở bán')}</button>
        <button type="button" role="tab" aria-selected={tab === 'newest'} onClick={() => setTab('newest')} className={pill(tab === 'newest')}>{tx('Mới mở bán')}</button>
      </div>
      {items.length ? (
        <Rail label={tab === 'upcoming' ? tx('Sự kiện sắp mở bán') : tx('Sự kiện mới mở bán')}>
          {items.map((e) => <PosterCard key={e.id} event={e} live={tab !== 'upcoming'} badge={tab === 'upcoming' ? tx('SẮP MỞ BÁN') : tx('MỚI MỞ BÁN')} />)}
        </Rail>
      ) : (
        <p className="text-sm text-muted dark:text-muted-night">{tx('Hiện chưa có sự kiện nào sắp mở bán.')}</p>
      )}
    </section>
  );
}

function Stars({ stars }) {
  if (!stars.length) return null;
  return (
    <section aria-labelledby="noi-bat">
      <SectionHead id="noi-bat" kicker={tx('Nghệ sĩ')} title={tx('Nghệ sĩ & ban tổ chức')} thin={tx('Nổi bật')} />
      <Rail label={tx('Nghệ sĩ và ban tổ chức nổi bật')}>
        {stars.map((s) => (
          <li key={`${s.kind}-${s.slug}`} className="shrink-0 snap-start">
            <Link to={`/?q=${encodeURIComponent(s.name)}`}
              className="glow-hover flex w-36 flex-col items-center gap-2 rounded-2xl border border-brand/25 bg-white/50 p-3 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand dark:bg-white/5">
              <span className="rounded-full bg-gradient-to-br from-brand to-ice p-[3px]">
                <Img sources={s.kind === 'artist' ? artistSources({ ...s, image_url: s.image }) : [s.image]} seed={s.slug} alt=""
                  className="h-24 w-24 rounded-full border-2 border-white dark:border-[#161618]" />
              </span>
              <span className="flex w-full items-center justify-center gap-1 text-sm font-semibold">
                <span className="truncate">{s.name}</span>
                {s.verified && <Icon name="verified" className={`h-4 w-4 shrink-0 ${accent}`} />}
              </span>
              <span className="text-xs text-muted dark:text-muted-night">{s.kind === 'artist' ? tx('Nghệ sĩ') : tx('Ban tổ chức')}</span>
            </Link>
          </li>
        ))}
      </Rail>
    </section>
  );
}

function Special({ items }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="dac-biet">
      <SectionHead id="dac-biet" kicker="Concert" title={tx('Sự kiện')} thin={tx('Đặc biệt')} />
      <Rail label={tx('Sự kiện đặc biệt')}>{items.map((e) => <PosterCard key={e.id} event={e} />)}</Rail>
    </section>
  );
}

// Personal picks from the Java recommender; hidden when that service is not running
function ForYou() {
  const items = useRecommendations({ limit: 8 });
  if (!items?.length) return null;
  return (
    <section aria-labelledby="cho-ban">
      <SectionHead id="cho-ban" kicker={tx('Dành cho bạn')} title={tx('Có thể bạn')} thin={tx('Sẽ thích')} />
      <ForYouGrid items={items} wide />
    </section>
  );
}

function Trending({ items }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="xu-huong">
      <SectionHead id="xu-huong" kicker={tx('Đang hot')} title={tx('Sự kiện')} thin={tx('Xu hướng')} />
      <Rail label={tx('Sự kiện xu hướng')}>
        {items.map((e, k) => (
          <li key={e.id} className="shrink-0 snap-start">
            <Link to={`/su-kien/${e.slug}`} className="group flex items-end focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
              aria-label={tx('Hạng {v0}: {title}', { v0: k + 1, title: e.title })}>
              <span className="rank-num -mr-4 select-none text-[7rem] font-black italic leading-none" aria-hidden="true">{k + 1}</span>
              <span className="glow-hover relative block w-72 rounded-2xl border border-black/5 dark:border-white/10"><span className="block overflow-hidden rounded-2xl">
                <Img sources={bannerSources(e)} seed={e.slug} alt="" className="aspect-video w-full transition-transform duration-300 group-hover:scale-105" /></span>
                <span className="absolute inset-x-0 bottom-0 rounded-b-2xl bg-gradient-to-t from-black/85 to-transparent p-3 pt-10 text-white">
                  <span className="line-clamp-1 text-sm font-bold">{e.title}</span>
                  <span className="text-xs text-neutral-200">{e.venue_city} • {formatShortDate(e.starts_at)}{e.min_price != null && tx(' • Từ {v0}', { v0: formatPrice(e.min_price) })}</span>
                </span>
              </span>
            </Link>
          </li>
        ))}
      </Rail>
    </section>
  );
}

function Resale({ items }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="ban-lai">
      <SectionHead id="ban-lai" kicker={tx('Lỡ đợt mở bán?')} title={tx('Vé bán lại')} thin={tx('Chính chủ')} more="/trang/chinh-sach-ban-lai-ve" />
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-brand/25 via-brand/10 to-ice/10 p-5 md:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
          <div className="flex shrink-0 flex-col gap-2 lg:w-60">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-white shadow-lg" aria-hidden="true"><Icon name="repeat" className="h-8 w-8" /></span>
            <p className="text-sm text-muted dark:text-muted-night">{tx('Giá không vượt mức trần của ban tổ chức. Người mua nhận vé mới mang tên mình.')}</p>
          </div>
          <div className="min-w-0 flex-1">
            <Rail label={tx('Sự kiện có vé bán lại')}>
              {items.map((e) => (
                <li key={e.id} className="w-64 shrink-0 snap-start">
                  <Link to={`/su-kien/${e.slug}#ve-ban-lai`}
                    className="glow-hover group flex h-full flex-col rounded-2xl border border-white/40 bg-white/70 p-2.5 backdrop-blur hover:border-brand focus-visible:outline-2 focus-visible:outline-brand dark:border-white/10 dark:bg-black/30">
                    <Img sources={bannerSources(e)} seed={e.slug} alt="" className="aspect-video w-full rounded-xl" />
                    <p className="mt-2 line-clamp-2 text-sm font-bold group-hover:underline">{e.title}</p>
                    <p className="mt-auto flex items-center gap-1 pt-1 text-xs text-muted dark:text-muted-night">
                      <Icon name="pin" className="h-4 w-4" /> {e.venue_city} • {formatShortDate(e.starts_at)}
                    </p>
                    <p className={`text-xs font-bold ${accent}`}>{e.resale_count} {tx('vé đang bán lại')}</p>
                  </Link>
                </li>
              ))}
            </Rail>
          </div>
        </div>
      </div>
    </section>
  );
}

function MembershipsSection({ plans }) {
  if (!plans.length) return null;
  return (
    <section aria-labelledby="the-thanh-vien">
      <SectionHead id="the-thanh-vien" kicker={tx('Mua vé sớm')} title={tx('Thẻ')} thin={tx('Thành viên')} more="/the-thanh-vien" />
      <Rail label={tx('Thẻ thành viên')}>
        {plans.map((p) => <li key={p.slug} className="w-72 shrink-0 snap-start sm:w-80"><MembershipCard plan={p} /></li>)}
      </Rail>
    </section>
  );
}

function BlogSection({ posts }) {
  const [cat, setCat] = useState('');
  if (!posts.length) return null;
  const shown = posts.filter((p) => !cat || p.category === cat).slice(0, 4);
  const [first, ...rest] = shown;
  const cats = Object.entries(BLOG_LABEL).filter(([code]) => posts.some((p) => p.category === code));
  return (
    <section aria-labelledby="blog-home">
      <SectionHead id="blog-home" kicker="Blog" title={tx('Tin tức')} thin={tx('& cẩm nang')} more="/blog" />
      <div className="no-scrollbar mb-5 flex gap-2 overflow-x-auto" role="group" aria-label={tx('Chuyên mục blog')}>
        <button type="button" aria-pressed={!cat} onClick={() => setCat('')} className={blogPill(!cat)}>{tx('Tất cả')}</button>
        {cats.map(([code, label]) => (
          <button key={code} type="button" aria-pressed={cat === code} onClick={() => setCat(code)} className={blogPill(cat === code)}>{label}</button>
        ))}
      </div>
      {first && <BlogCard post={first} featured />}
      {rest.length > 0 && (
        <ul className="mt-4 grid gap-4 lg:grid-cols-2">
          {rest.map((p) => <li key={p.slug}><BlogCard post={p} /></li>)}
        </ul>
      )}
    </section>
  );
}

// "Try the 3D view" block: big stage picture on the left, headline + checklist on the right
function Preview3D({ event }) {
  const points = [tx('Góc nhìn thật từ từng ghế'), tx('Khán giả và lightstick sống động'), tx('Đổi ghế ngay trên sơ đồ'), tx('Hiệu ứng sân khấu theo show')];
  return (
    <section aria-labelledby="xem-3d" className="grid items-center gap-10 lg:grid-cols-2">
      <div className="relative -mx-4 md:mx-0">
        <img src="/images/events/giua-mot-van-tour-mo-rong/san-khau.jpg" alt="" loading="lazy" className="aspect-square w-full object-cover md:aspect-[4/3.4]" />
        <span className="absolute -bottom-4 -right-4 hidden h-28 w-28 border-b-4 border-r-4 border-brand md:block" aria-hidden="true" />
      </div>
      <div>
        <DisplayTitle id="xem-3d" kicker={tx('Chỉ có ở OTICKET')} bold={tx('Xem thử Seatmap 3D')} thin={tx('Trước khi mua vé')} />
        <p className="mt-5 max-w-lg text-lg leading-relaxed text-muted dark:text-muted-night">
          {tx('Chọn bất kỳ ghế nào và nhìn tới sân khấu đúng như khi bạn ngồi ở đó.')}
        </p>
        <ul className="mt-6 grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {points.map((p) => (
            <li key={p} className="flex items-center gap-3 font-heading text-base font-semibold">
              <Icon name="checkCircle" className="h-8 w-8 shrink-0 text-brand-soft" /> {p}
            </li>
          ))}
        </ul>
        {event && <ArrowPill to={`/su-kien/${event.slug}/xem-thu`} solid className="mt-8">{tx('Thử ngay')}</ArrowPill>}
      </div>
    </section>
  );
}

// "What you get" block: headline on the left, feature cards (white tiles with accent icons) on the right
function Perks() {
  const perks = [
    { icon: 'ticket', title: tx('Vé chính chủ'), text: tx('Vé mang tên người nhận, không lo vé giả.') },
    { icon: 'lock', title: tx('QR mở bằng PIN'), text: tx('Mã QR chỉ hiện khi nhập PIN và tự ẩn sau 60 giây.') },
    { icon: 'repeat', title: tx('Bán lại an toàn'), text: tx('Giá không vượt mức trần, người mua nhận vé mới.') },
    { icon: 'target', title: tx('Luyện săn vé'), text: tx('Tập trước với phòng chờ và người mua giả lập.') },
  ];
  return (
    <section aria-labelledby="quyen-loi" className="full-bleed relative overflow-hidden px-6 py-28 text-ice md:px-[max(4rem,calc(50vw-40rem))]">
      <div className="fade-edges absolute inset-0" aria-hidden="true">
        <img src={CROWD_IMAGE} alt="" loading="lazy" className="h-full w-full object-cover" />
        <div className="absolute inset-0 bg-black/60" />
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/45 to-transparent" />
      </div>
      <div className="relative grid gap-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-center">
      <div>
        <DisplayTitle id="quyen-loi" kicker="OTICKET" bold={tx('Bạn nhận được gì')} thin={tx('Khi mua vé ở đây')} size="sm" />
        <p className="mt-5 max-w-md text-lg leading-relaxed text-ice/80">
          {tx('Vé mang tên người nhận, mã QR chỉ hiện khi nhập mã PIN và tự ẩn sau 60 giây.')}
        </p>
        <ArrowPill to="/trang/huong-dan-mua-ve" className="mt-8">{tx('Hướng dẫn mua vé')}</ArrowPill>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2">
        {perks.map((p, i) => (
          <li key={p.title} className={`glow-wrap ${['glow-a', 'glow-b', 'glow-c', 'glow-d'][i % 4]}`}>
            <div className="glow-halo" aria-hidden="true" />
            <div className="glow-card flex h-full min-h-60 flex-col justify-between gap-8 p-7 text-white">
              <Icon name={p.icon} className="h-8 w-8 shrink-0 text-white/90 [stroke-width:2.5]" />
              <div>
                <p className="mb-2 text-xl font-medium tracking-[-0.025em]">{p.title}</p>
                <p className="text-sm leading-relaxed text-[#9ca3af]">{p.text}</p>
              </div>
            </div>
          </li>
        ))}
      </ul>
      </div>
    </section>
  );
}

function CategorySection({ cat }) {
  const id = `the-loai-${cat.code}`;
  return (
    <section aria-labelledby={id}>
      <SectionHead id={id} kicker={tx('Thể loại')} title={cat.label} more={`/?category=${cat.code}`} />
      <div className="grid grid-cols-2 gap-x-4 gap-y-7 lg:grid-cols-4">
        {cat.items.slice(0, 4).map((e) => <EventCard key={e.id} event={e} compact wide />)}
      </div>
    </section>
  );
}

// ---------- List / search results ----------

function AllEvents({ q, category, sort, cats, update }) {
  const [list, setList] = useState({ loading: true, error: '', items: [] });
  useEffect(() => {
    let cancelled = false;
    setList((s) => ({ ...s, loading: true, error: '' }));
    api('/events', { q, category, sort })
      .then((d) => !cancelled && setList({ loading: false, error: '', items: d.items }))
      .catch((e) => !cancelled && setList({ loading: false, error: e.message, items: [] }));
    return () => { cancelled = true; };
  }, [q, category, sort]);

  const chip = (active) =>
    `h-11 shrink-0 rounded-full border px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
      active ? 'border-[#28282a] bg-[#28282a] text-white dark:border-white dark:bg-white dark:text-black'
             : 'border-black/15 bg-white text-[#2e2e2e] hover:border-black/40 dark:border-white/25 dark:bg-[#28282a] dark:text-[#c4c2c3] dark:hover:text-white'}`;
  const catLabel = cats.find((c) => c.code === category)?.label;
  const heading = q ? tx('Kết quả cho “{q}”', { q }) : catLabel ? tx('Sự kiện {catLabel}', { catLabel }) : tx('Tất cả sự kiện');

  return (
    <section aria-labelledby="all-events" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand/15 text-brand dark:text-brand-soft" aria-hidden="true"><Icon name="explore" className="h-5 w-5" /></span>
        <h2 id="all-events" className="mr-3 text-xl font-bold">{heading}</h2>
        <div className="flex-1" />
        <select aria-label={tx('Sắp xếp')} value={sort} onChange={(e) => update('sort', e.target.value === 'soonest' ? '' : e.target.value)} className={sel}>
          <option value="soonest">{tx('Sắp diễn ra')}</option>
          <option value="price_asc">{tx('Giá thấp đến cao')}</option>
          <option value="price_desc">{tx('Giá cao đến thấp')}</option>
        </select>
      </div>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        <button type="button" aria-pressed={!category} onClick={() => update('category', '')} className={chip(!category)}>{tx('Tất cả')}</button>
        {cats.map((c) => (
          <button key={c.code} type="button" aria-pressed={category === c.code} onClick={() => update('category', c.code)} className={chip(category === c.code)}>{c.label}</button>
        ))}
      </div>

      {list.error && (
        <div role="alert" className="rounded-2xl border border-brand p-5 text-sm">
          <p className="font-semibold">{tx('Chưa tải được danh sách sự kiện')}</p>
          <p className="mt-1 text-muted dark:text-muted-night">{list.error}{tx('. Kiểm tra backend đã chạy (npm run dev trong thư mục backend) và MySQL đã bật.')}</p>
        </div>
      )}
      {list.loading && <VinylLoader label={tx('Đang tải…')} />}
      {!list.loading && !list.error && list.items.length === 0 && (
        <p className="text-base text-muted dark:text-muted-night">{tx('Chưa có sự kiện phù hợp. Thử bỏ bớt điều kiện lọc.')}</p>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4">
        {list.items.map((e) => <EventCard key={e.id} event={e} compact wide />)}
      </div>
    </section>
  );
}

// about = the About page: only the About block, right under the header, ending with its call to action
export default function Home({ about = false }) {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const sort = params.get('sort') || 'soonest';
  const filtering = Boolean(q || category);

  const { hash } = useLocation();
  // Links with a hash (e.g. "#all-events"): jump to that block once the page is there
  const hadHash = useRef(false);
  useEffect(() => {
    if (!hash) {
      // back to "Explore" from the About block: return to the top
      if (hadHash.current) window.scrollTo({ top: 0, behavior: 'smooth' });
      hadHash.current = false;
      return undefined;
    }
    hadHash.current = true;
    const t = setTimeout(() => document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView({ behavior: 'smooth' }), 80);
    return () => clearTimeout(t);
  }, [hash]);
  const [cats, setCats] = useState([]);
  const [home, setHome] = useState(EMPTY);

  useEffect(() => {
    api('/categories').then(setCats).catch(() => {});
    api('/events/home').then((d) => setHome({ ...EMPTY, ...d })).catch(() => {});
  }, []);

  const update = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next);
  };

  if (filtering) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="sr-only">{tx('Tìm sự kiện')}</h1>
        <Link to="/" className="flex items-center gap-1 self-start text-sm font-semibold underline"><Icon name="left" className="h-5 w-5" /> {tx('Về trang chủ')}</Link>
        <AllEvents q={q} category={category} sort={sort} cats={cats} update={update} />
      </div>
    );
  }

  const firstHot = home.hot[0];
  const [catA, catB, ...catRest] = home.categories;
  // Hero: featured events first, those with real artwork ahead of the ones using the default picture
  const seen = new Set();
  const heroItems = [...home.special, ...home.hot]
    .filter((e) => !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => Number(Boolean(b.poster_url)) - Number(Boolean(a.poster_url)))
    .slice(0, 6);
  // Site figures for the hero's bottom row
  const all = new Map([...home.hot, ...home.upcoming, ...home.newest, ...home.special, ...home.trending].map((e) => [e.id, e]));
  const stats = [
    { icon: '#', value: all.size, label: tx('Sự kiện đang mở bán') },
    { icon: '@', value: new Set([...all.values()].map((e) => e.venue_city).filter(Boolean)).size, label: tx('Thành phố') },
    { icon: '*', value: home.stars.length, label: tx('Nghệ sĩ & ban tổ chức') },
    { icon: '%', value: 100, suffix: '%', label: tx('Vé chính chủ') },
  ];
  if (about) {
    return (
      <div className="sec-counter flex flex-col gap-24">
        <h1 className="sr-only">{tx('Giới thiệu')}</h1>
        <AboutSection />
      </div>
    );
  }

  return (
    <div className="sec-counter flex flex-col gap-24">
      <h1 className="sr-only">{tx('OTICKET: khám phá sự kiện')}</h1>
      <BannerCarousel items={heroItems} stats={all.size ? stats : []} />
      <RibbonShowcase events={[...all.values()].sort((x, y) => Number(Boolean(y.poster_url)) - Number(Boolean(x.poster_url)))} />
      <SaleTabs upcoming={home.upcoming} newest={home.newest} />
      <Stars stars={home.stars} />
      <Special items={home.special} />
      <Trending items={home.trending} />
      <ForYou />
      <Resale items={home.resale} />
      <MembershipsSection plans={home.memberships} />
      <Preview3D event={heroItems[0] || firstHot} />
      {catA && <CategorySection cat={catA} />}
      {catB && <CategorySection cat={catB} />}
      <Perks />
      {catRest.map((c) => <CategorySection key={c.code} cat={c} />)}
      <BlogSection posts={home.blog} />
      <AllEvents q="" category="" sort={sort} cats={cats} update={update} />
    </div>
  );
}
