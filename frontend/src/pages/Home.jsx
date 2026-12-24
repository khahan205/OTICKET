import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import BannerCarousel from '../components/BannerCarousel.jsx';
import BlogCard, { BLOG_LABEL } from '../components/BlogCard.jsx';
import EventCard from '../components/EventCard.jsx';
import MembershipCard from '../components/MembershipCard.jsx';
import Icon from '../components/Icon.jsx';
import Img from '../components/Img.jsx';
import {
  artistSources, bannerSources, formatDateTime, formatPrice, formatShortDate, posterSources,
} from '../format.js';
import { tx } from '../i18n.jsx';

const accent = 'text-[#007A33] dark:text-brand-soft';
const sel = 'h-12 rounded-xl border border-neutral-300 bg-white px-4 text-sm focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface';
const CATEGORY_ICON = { festival: 'star', edm: 'sparkle', classical: 'mask', other: 'mask' };
const EMPTY = { hot: [], upcoming: [], newest: [], special: [], trending: [], resale: [], categories: [], stars: [], memberships: [], blog: [] };
const blogPill = (on) => `h-10 shrink-0 rounded-full px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
  on ? 'bg-brand text-ink' : 'border border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-surface'}`;

// ---------- Shared building blocks ----------

// Section title: icon + name + (optional) "See more"
function SectionHead({ id, icon, title, more }) {
  return (
    <div className="mb-4 flex items-center gap-2">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand/15 text-[#007A33] dark:text-brand-soft" aria-hidden="true">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <h2 id={id} className="text-xl font-bold">{title}</h2>
      {more && (
        <Link to={more} className="ml-1 flex items-center text-sm font-semibold text-muted hover:text-ink dark:text-muted-night dark:hover:text-white">
          <span className="sr-only">{tx('Xem thêm')} {title}</span><Icon name="right" className="h-5 w-5" />
        </Link>
      )}
    </div>
  );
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
function PosterCard({ event, badge }) {
  return (
    <li className="w-44 shrink-0 snap-start sm:w-52">
      <Link to={`/su-kien/${event.slug}`} className="group block rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand">
        <div className="relative overflow-hidden rounded-2xl border border-black/5 dark:border-white/10">
          <Img sources={posterSources(event)} seed={event.slug} alt="" className="aspect-[3/4] w-full transition-transform duration-300 group-hover:scale-105" />
          {badge && (
            <span className="absolute bottom-3 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-brand px-3 py-1 text-xs font-extrabold text-ink shadow-lg">
              ✦ {badge} ✦
            </span>
          )}
        </div>
        <p className="mt-2 line-clamp-2 text-sm font-bold group-hover:underline">{event.title}</p>
        <p className="text-xs text-muted dark:text-muted-night">
          {badge === tx('SẮP MỞ BÁN') ? tx('Mở bán {v0}', { v0: formatDateTime(event.sale_starts_at) }) : `${event.venue_city} • ${formatShortDate(event.starts_at)}`}
        </p>
      </Link>
    </li>
  );
}

// ---------- Homepage sections ----------

function SaleTabs({ upcoming, newest }) {
  const [tab, setTab] = useState(upcoming.length ? 'upcoming' : 'newest');
  const items = tab === 'upcoming' ? upcoming : newest;
  if (!upcoming.length && !newest.length) return null;
  const pill = (on) => `h-10 rounded-full px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
    on ? 'bg-brand text-ink' : 'border border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-surface'}`;
  return (
    <section aria-label={tx('Sự kiện sắp mở bán và mới mở bán')}>
      <div className="mb-4 flex gap-2" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'upcoming'} onClick={() => setTab('upcoming')} className={pill(tab === 'upcoming')}>{tx('Sắp mở bán')}</button>
        <button type="button" role="tab" aria-selected={tab === 'newest'} onClick={() => setTab('newest')} className={pill(tab === 'newest')}>{tx('Mới mở bán')}</button>
      </div>
      {items.length ? (
        <Rail label={tab === 'upcoming' ? tx('Sự kiện sắp mở bán') : tx('Sự kiện mới mở bán')}>
          {items.map((e) => <PosterCard key={e.id} event={e} badge={tab === 'upcoming' ? tx('SẮP MỞ BÁN') : tx('MỚI MỞ BÁN')} />)}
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
      <SectionHead id="noi-bat" icon="star" title={tx('Nghệ sĩ & ban tổ chức nổi bật')} />
      <Rail label={tx('Nghệ sĩ và ban tổ chức nổi bật')}>
        {stars.map((s) => (
          <li key={`${s.kind}-${s.slug}`} className="shrink-0 snap-start">
            <Link to={`/?q=${encodeURIComponent(s.name)}`}
              className="flex w-36 flex-col items-center gap-2 rounded-2xl border border-brand/25 bg-white/50 p-3 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand dark:bg-white/5">
              <span className="rounded-full bg-gradient-to-br from-brand to-teal-500 p-[3px]">
                <Img sources={s.kind === 'artist' ? artistSources({ ...s, image_url: s.image }) : [s.image]} seed={s.slug} alt=""
                  className="h-24 w-24 rounded-full border-2 border-white dark:border-[#27272a]" />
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
      <SectionHead id="dac-biet" icon="sparkle" title={tx('Sự kiện đặc biệt')} />
      <Rail label={tx('Sự kiện đặc biệt')}>{items.map((e) => <PosterCard key={e.id} event={e} />)}</Rail>
    </section>
  );
}

function Trending({ items }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="xu-huong">
      <SectionHead id="xu-huong" icon="fire" title={tx('Sự kiện xu hướng')} />
      <Rail label={tx('Sự kiện xu hướng')}>
        {items.map((e, k) => (
          <li key={e.id} className="shrink-0 snap-start">
            <Link to={`/su-kien/${e.slug}`} className="group flex items-end focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand"
              aria-label={tx('Hạng {v0}: {title}', { v0: k + 1, title: e.title })}>
              <span className="rank-num -mr-4 select-none text-[7rem] font-black italic leading-none" aria-hidden="true">{k + 1}</span>
              <span className="relative block w-72 overflow-hidden rounded-2xl border border-black/5 dark:border-white/10">
                <Img sources={bannerSources(e)} seed={e.slug} alt="" className="aspect-video w-full transition-transform duration-300 group-hover:scale-105" />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3 pt-10 text-white">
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
      <SectionHead id="ban-lai" icon="repeat" title={tx('Bán lại vé')} more="/trang/chinh-sach-ban-lai-ve" />
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-brand/25 via-brand/10 to-teal-500/20 p-5 md:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center">
          <div className="flex shrink-0 flex-col gap-2 lg:w-60">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand text-ink shadow-lg" aria-hidden="true"><Icon name="repeat" className="h-8 w-8" /></span>
            <p className="text-2xl font-extrabold leading-tight">{tx('Vé bán lại')}<br /><span className={accent}>{tx('chính chủ')}</span></p>
            <p className="text-sm text-muted dark:text-muted-night">{tx('Giá không vượt mức trần của ban tổ chức. Người mua nhận vé mới mang tên mình.')}</p>
          </div>
          <div className="min-w-0 flex-1">
            <Rail label={tx('Sự kiện có vé bán lại')}>
              {items.map((e) => (
                <li key={e.id} className="w-64 shrink-0 snap-start">
                  <Link to={`/su-kien/${e.slug}#ve-ban-lai`}
                    className="group flex h-full flex-col overflow-hidden rounded-2xl border border-white/40 bg-white/70 p-2.5 backdrop-blur hover:border-brand focus-visible:outline-2 focus-visible:outline-brand dark:border-white/10 dark:bg-black/30">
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
      <SectionHead id="the-thanh-vien" icon="star" title={tx('Thẻ thành viên')} more="/the-thanh-vien" />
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
      <SectionHead id="blog-home" icon="list" title="Blog" more="/blog" />
      <div className="no-scrollbar mb-5 flex gap-2 overflow-x-auto" role="group" aria-label={tx('Chuyên mục blog')}>
        <button type="button" aria-pressed={!cat} onClick={() => setCat('')} className={blogPill(!cat)}>{tx('Tất cả')}</button>
        {cats.map(([code, label]) => (
          <button key={code} type="button" aria-pressed={cat === code} onClick={() => setCat(code)} className={blogPill(cat === code)}>{label}</button>
        ))}
      </div>
      {first && <BlogCard post={first} featured />}
      <div className="mt-2 flex flex-col divide-y divide-neutral-200 dark:divide-night-line">
        {rest.map((p) => <div key={p.slug} className="py-5"><BlogCard post={p} /></div>)}
      </div>
    </section>
  );
}

// Banner introducing OTICKET's features (this slot can also hold partner ads)
function Promo({ icon, title, text, to, cta, tone }) {
  return (
    <aside className={`relative flex flex-col gap-4 overflow-hidden rounded-3xl p-6 text-white sm:flex-row sm:items-center md:p-8 ${tone}`}>
      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/15" aria-hidden="true"><Icon name={icon} className="h-9 w-9" /></span>
      <div className="flex-1">
        <p className="text-2xl font-extrabold">{title}</p>
        <p className="mt-1 text-base text-white/85">{text}</p>
      </div>
      {to && <Link to={to} className="flex h-12 shrink-0 items-center justify-center rounded-xl bg-white px-6 text-sm font-bold text-ink hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-white">{cta}</Link>}
      <span className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10" aria-hidden="true" />
    </aside>
  );
}

function CategorySection({ cat }) {
  const id = `the-loai-${cat.code}`;
  return (
    <section aria-labelledby={id}>
      <SectionHead id={id} icon={CATEGORY_ICON[cat.code] || 'music'} title={cat.label} more={`/?category=${cat.code}`} />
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
      active ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-ink'
             : 'border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-surface'}`;
  const catLabel = cats.find((c) => c.code === category)?.label;
  const heading = q ? tx('Kết quả cho “{q}”', { q }) : catLabel ? tx('Sự kiện {catLabel}', { catLabel }) : tx('Tất cả sự kiện');

  return (
    <section aria-labelledby="all-events" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand/15 text-[#007A33] dark:text-brand-soft" aria-hidden="true"><Icon name="explore" className="h-5 w-5" /></span>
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
      {list.loading && <p className="text-sm text-muted dark:text-muted-night">{tx('Đang tải…')}</p>}
      {!list.loading && !list.error && list.items.length === 0 && (
        <p className="text-base text-muted dark:text-muted-night">{tx('Chưa có sự kiện phù hợp. Thử bỏ bớt điều kiện lọc.')}</p>
      )}
      <div className="grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4">
        {list.items.map((e) => <EventCard key={e.id} event={e} compact wide />)}
      </div>
    </section>
  );
}

export default function Home() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '';
  const category = params.get('category') || '';
  const sort = params.get('sort') || 'soonest';
  const filtering = Boolean(q || category);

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
  return (
    <div className="flex flex-col gap-12">
      <h1 className="sr-only">{tx('OTICKET: khám phá sự kiện')}</h1>
      <BannerCarousel items={home.hot} />
      <SaleTabs upcoming={home.upcoming} newest={home.newest} />
      <Stars stars={home.stars} />
      <Special items={home.special} />
      <Trending items={home.trending} />
      <Resale items={home.resale} />
      <MembershipsSection plans={home.memberships} />
      <Promo icon="cube" tone="bg-gradient-to-r from-[#007A33] via-brand to-teal-600"
        title={tx('Xem thử góc nhìn 3D trước khi mua vé')}
        text={tx('Chọn bất kỳ ghế nào và nhìn tới sân khấu đúng như khi bạn ngồi ở đó.')}
        to={firstHot ? `/su-kien/${firstHot.slug}/xem-thu` : null} cta={tx('Thử ngay')} />
      {catA && <CategorySection cat={catA} />}
      {catB && <CategorySection cat={catB} />}
      <Promo icon="shield" tone="bg-gradient-to-r from-emerald-950 via-[#0f5132] to-[#007A33]"
        title={tx('Vé chính chủ, an toàn khi vào cổng')}
        text={tx('Vé mang tên người nhận, mã QR chỉ hiện khi nhập mã PIN và tự ẩn sau 60 giây.')}
        to="/trang/huong-dan-mua-ve" cta={tx('Hướng dẫn mua vé')} />
      {catRest.map((c) => <CategorySection key={c.code} cat={c} />)}
      <BlogSection posts={home.blog} />
      <AllEvents q="" category="" sort={sort} cats={cats} update={update} />
    </div>
  );
}
