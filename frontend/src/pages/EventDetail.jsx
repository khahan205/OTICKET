import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, post } from '../api.js';
import { useAuth } from '../auth.jsx';
import EventCard from '../components/EventCard.jsx';
import { ForYouGrid, useRecommendations } from '../components/ForYou.jsx';
import { FlipCountdown, VinylLoader, usePosterTheme } from '../components/Concert.jsx';
import Icon from '../components/Icon.jsx';
import { ArrowPill, DisplayTitle, SectionHeader, SectionTabs, StatLine, splitTitle } from '../components/Display.jsx';
import { BadgeRow } from '../components/BannerCarousel.jsx';
import Img from '../components/Img.jsx';
import { ASSIGNMENT_SHORT } from '../lib/assignment.js';
import { rememberView } from '../lib/jx.js';
import {
  artistSources, formatDate, formatPrice, formatShowTime, formatTime, heroSources, parseDT, posterSources, CROWD_IMAGE,
} from '../format.js';
import { tx, tmap } from '../i18n.jsx';

// Accent taken from the event poster (CSS variables set on the page), with the site green as fallback
const accent = 'text-[var(--ev-deep,#B00818)] dark:text-[var(--ev-soft,#FF4D5E)]';
const evBtn = 'flex items-center justify-center gap-2 rounded-xl px-7 text-base font-bold transition-[filter,box-shadow] hover:brightness-110 ' +
  'bg-[var(--ev,#E20A21)] text-[var(--ev-on,#FFFFFF)] shadow-[0_0_22px_var(--ev-glow,rgb(226_10_33/0.35))] ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink dark:focus-visible:outline-white';
const surface = 'rounded-[1.75rem] border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface';

// Buy button label by sale state
const STATE_LABEL = tmap({
  sold_out: 'Hết vé', closed: 'Đã đóng bán vé', ended: 'Sự kiện đã kết thúc', cancelled: 'Sự kiện đã hủy',
});
const SHOW_STATE_LABEL = tmap({ sold_out: 'Hết vé', closed: 'Đã đóng bán vé', cancelled: 'Sự kiện đã hủy', ended: 'Suất diễn đã kết thúc' });

// Section: poster-style heading (kicker, heavy line, thin line) above a plain card
function Panel({ id, kicker, title, thin, action, children, bodyClass = 'p-5' }) {
  return (
    <section aria-labelledby={id}>
      <SectionHeader id={id} kicker={kicker} title={title} thin={thin} action={action} className="mb-6" />
      <div className={`overflow-hidden ${surface} ${bodyClass}`}>{children}</div>
    </section>
  );
}

// Compact price for the big ticket numbers: 2.500.000 -> "2,5tr", 700.000 -> "700K"
function shortPrice(p) {
  if (p >= 1e6) return `${(p / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}tr`;
  if (p >= 1e3) return `${Math.round(p / 1e3)}K`;
  return String(p);
}

// "Favorite" heart button: saves the event to the Favorite events page
function FavoriteButton({ eventId, initial }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  useEffect(() => setOn(initial), [initial]);
  const toggle = async () => {
    if (!user) { navigate('/dang-nhap', { state: { from: pathname } }); return; }
    setBusy(true);
    try { setOn((await post(`/favorites/${eventId}`)).favorite); } catch { /* keep the current state */ } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={toggle} disabled={busy} aria-pressed={on} aria-label={on ? tx('Bỏ quan tâm sự kiện') : tx('Quan tâm sự kiện')}
      title={on ? tx('Bỏ quan tâm') : tx('Quan tâm')}
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border focus-visible:outline-2 focus-visible:outline-brand ${
        on ? 'border-brand bg-brand/15 text-[#B00818] dark:text-brand-soft' : 'border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-line'}`}>
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 20s-7-4.5-7-10a4 4 0 017-2 4 4 0 017 2c0 5.5-7 10-7 10z" />
      </svg>
    </button>
  );
}

// Promote membership cards that give presale access for this event
function MemberPlans({ plans }) {
  if (!plans.length) return null;
  return (
    <section aria-labelledby="mua-som" className="rounded-2xl border border-brand/40 bg-gradient-to-r from-brand/10 to-ice/10 p-5">
      <h2 id="mua-som" className="flex items-center gap-2 text-base font-bold"><Icon name="star" className={`h-5 w-5 ${accent}`} /> {tx('Mua vé sớm với thẻ thành viên')}</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {plans.map((p) => (
          <li key={p.slug} className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span><b style={{ color: p.color }}>{p.name}</b> {tx('· mua sớm')} {p.presale_hours} {tx('giờ trước giờ mở bán ·')} {formatPrice(p.price)}/{p.duration_months} {tx('tháng')}</span>
            <Link to={`/the-thanh-vien/${p.slug}`} className="font-semibold underline">{tx('Xem thẻ')}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Stage-light backdrop: the poster blown up and blurred behind the whole page, tinted with the poster color
function Ambient({ ev, color }) {
  const list = posterSources(ev).filter((u) => u && !u.endsWith('.gif'));
  const [i, setI] = useState(0);
  const src = list[i];
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
      {src && <img src={src} alt="" onError={() => setI((n) => n + 1)} className="h-full w-full scale-125 object-cover opacity-30 blur-3xl saturate-150 dark:opacity-35" />}
      {color && <div className="absolute inset-0" style={{ background: `radial-gradient(60% 50% at 50% 0%, ${color}55, transparent 70%)` }} />}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/60 to-white dark:via-black/70 dark:to-black" />
    </div>
  );
}

// ---------- 1. Hero: the event banner across the full width, poster-style headline, venue / date on the right ----------
function Hero({ ev }) {
  const next = ev.shows.find((s) => s.sale_state === 'on_sale' || s.sale_state === 'upcoming') || ev.shows[0];
  const more = ev.shows.length - 1;
  const single = ev.shows.length === 1;
  const presaleShow = ev.shows.find((s) => s.sale_state === 'upcoming' && s.member_presale?.open);
  let action;
  if (ev.sale_state === 'on_sale') {
    action = single
      ? <ArrowPill to={`/su-kien/${ev.shows[0].slug}/chon-ghe`} solid>{tx('Mua vé ngay')}</ArrowPill>
      : <ArrowPill href="#lich-dien" solid>{tx('Mua vé ngay')}</ArrowPill>;
  } else if (presaleShow) {
    action = <ArrowPill to={`/su-kien/${presaleShow.slug}/chon-ghe`} solid>{tx('Mua sớm dành cho thành viên')}</ArrowPill>;
  } else if (ev.sale_state === 'upcoming') {
    action = (
      <div className="flex flex-col gap-2">
        <div className="rounded-[1.75rem] bg-[#28282a]/90 p-3 ring-1 ring-white/20 backdrop-blur">
          <p className="mb-2 text-center text-xs font-bold uppercase tracking-wider text-muted-night">
            {tx('Mở bán')} {formatDate(next.sale_starts_at)} · {formatTime(next.sale_starts_at)}
          </p>
          <FlipCountdown to={next.sale_starts_at} small onDone={() => window.location.reload()} />
        </div>
        {next.member_presale && (
          <p className="text-sm font-semibold text-brand-soft">
            {tx('Thẻ thành viên của bạn được mua sớm từ')} {formatTime(next.member_presale.opens_at)}, {formatDate(next.member_presale.opens_at)}
          </p>
        )}
      </div>
    );
  } else {
    action = <p className="inline-flex h-12 items-center rounded-full border border-white/30 px-7 font-medium text-white/70">{STATE_LABEL[ev.sale_state]}</p>;
  }
  const [bold, thin] = splitTitle(ev.title);
  const headliner = ev.artists.find((a) => a.is_headliner) || ev.artists[0];
  const long = Math.max(bold.length, thin.length) > 22;
  const facts = [
    { icon: '@', label: tx('Địa điểm'), value: ev.venue.name },
    { icon: '*', label: tx('Ngày diễn'), value: `${formatDate(next.starts_at)} · ${formatTime(next.starts_at)}${more > 0 ? ` (+${more})` : ''}` },
    { icon: '<', label: tx('Giá từ'), value: ev.min_price != null ? formatPrice(ev.min_price) : null },
  ].filter((f) => f.value);

  return (
    <header
      onPointerMove={(e) => {
        // move only the glow layer (a transform, no repaint)
        const spot = e.currentTarget.querySelector('.spotlight');
        if (!spot) return;
        const r = e.currentTarget.getBoundingClientRect();
        spot.style.setProperty('--mx', `${e.clientX - r.left}px`);
        spot.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}
      className="full-bleed relative -mt-28 flex min-h-[46rem] flex-col items-center overflow-hidden px-4 pb-10 pt-36 text-white md:min-h-[100dvh] md:px-8">
      <div className="fade-edges absolute inset-0">
        <Img key={ev.slug} sources={heroSources(ev)} seed={ev.slug} alt={`Banner ${ev.title}`} className="kenburns h-full w-full" />
        <div className="absolute inset-0 bg-[#2a2a2e]/65" aria-hidden="true" />
        {/* a deeper grey pool behind the centred text */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_45%,rgb(24_24_27/0.6),transparent)]" aria-hidden="true" />
        <div className="spotlight" aria-hidden="true" />
      </div>
      <div className="relative flex w-full max-w-[76rem] flex-1 flex-col items-center justify-center text-center">
        <div className="reveal mb-6" style={{ '--d': '0.05s' }}><BadgeRow className="bob" text={headliner?.name || 'Concert'} /></div>
        <h1 className={`font-dot max-w-full leading-[1.02] ${long ? 'text-[clamp(2.75rem,7.6vw,7.5rem)]' : 'text-[clamp(3.25rem,9.5vw,9rem)]'}`}>
          <span className="reveal block [filter:none]" style={{ '--d': '0.12s' }}>{bold}</span>
          {thin && <span className="reveal block text-white/70 [filter:none]" style={{ '--d': '0.3s' }}>{thin}</span>}
        </h1>
        <p className="reveal mt-7 max-w-[44rem] text-lg leading-relaxed md:text-xl text-[#d0d0d0]/80" style={{ '--d': '0.28s' }}>
          {[ev.venue.name, ev.venue.address_line].filter(Boolean).join(' · ')}
        </p>
        <div className="reveal mt-8 flex flex-wrap items-center justify-center gap-3" style={{ '--d': '0.4s' }}>
          {action}
          <ArrowPill to={`/su-kien/${next.slug}/xem-thu`}>{tx('Xem thử Seatmap 3D')}</ArrowPill>
          <ArrowPill to={`/su-kien/${next.slug}/concert-3d`}>{tx('Xem concert 3D')}</ArrowPill>
          <FavoriteButton eventId={ev.id} initial={ev.is_favorite} />
        </div>
      </div>
      <dl className={`relative mt-10 grid w-full max-w-[57.5rem] gap-5 text-center ${facts.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        {facts.map((f, i) => (
          <div key={f.label} className="reveal flex flex-col items-center gap-1" style={{ '--d': `${0.5 + i * 0.08}s` }}>
            <span className="font-dot text-[2rem] leading-none" aria-hidden="true">{f.icon}</span>
            <dt className="order-3 text-[0.8125rem] text-[#8e8e8e]">{f.label}</dt>
            <dd className="order-2 text-xl tracking-[-0.02em]">{f.value}</dd>
          </div>
        ))}
      </dl>
    </header>
  );
}

// ---------- Ticket prices: three strips cut from the poster + big prices per tier ----------
function Tickets({ ev }) {
  const show = ev.shows.find((s) => s.sale_state === 'on_sale') || ev.shows.find((s) => s.sale_state === 'upcoming') || ev.shows[0];
  const tiers = [...(show?.tiers || [])].sort((a, b) => b.price - a.price);
  if (!tiers.length) return null;
  const buy = show.sale_state === 'on_sale' ? `/su-kien/${show.slug}/chon-ghe` : null;
  return (
    <section id="ve" aria-labelledby="ve-title" className="scroll-mt-40 grid gap-10 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:items-center">
      <div className="grid h-80 grid-cols-3 gap-2 md:h-[28rem]" aria-hidden="true">
        {['0%', '50%', '100%'].map((pos) => (
          <Img key={pos} sources={[ev.poster_url, `/images/posters/${ev.slug}.jpg`, CROWD_IMAGE]} seed={ev.slug} position={`${pos} 50%`} className="h-full w-full" />
        ))}
      </div>
      <div>
        <DisplayTitle id="ve-title" kicker={ev.shows.length > 1 ? formatShowTime(show.starts_at, show.ends_at) : 'Concert'}
          bold={tx('Vé online')} thin={show.sale_state === 'on_sale' ? tx('Đang mở bán') : tx('Sắp mở bán')} />
        <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2">
          {tiers.map((t) => (
            <li key={t.id}>
              <StatLine value={shortPrice(t.price)} title={t.name}
                sub={t.seats_available === 0 ? tx('Hết vé') : t.kind === 'standing' ? tx('Vé đứng') : tx('Còn vé')} />
            </li>
          ))}
        </ul>
        <div className="mt-9 flex flex-wrap gap-3">
          {buy && <ArrowPill to={buy} solid>{tx('Chọn chỗ ngay')}</ArrowPill>}
          <ArrowPill href="#lich-dien">{tx('Chi tiết hạng vé')}</ArrowPill>
        </div>
      </div>
    </section>
  );
}

// ---------- 2. Introduction: description + images (poster, seatmap, benefits), collapsible ----------
function Intro({ ev }) {
  const inner = useRef(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const LIMIT = 640; // px

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setLong(el.scrollHeight > LIMIT + 80));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (!ev.description && !ev.intro_images.length) return null;
  const clipped = long && !open;
  return (
    <Panel id="gioi-thieu" kicker="Concert" title={tx('Giới thiệu')} thin={tx('Về sự kiện')} bodyClass="relative p-5 md:p-7">
      <div style={clipped ? { maxHeight: LIMIT, overflow: 'hidden' } : undefined}>
        <div ref={inner} className="flex flex-col gap-5">
          {ev.description && <p className="whitespace-pre-line text-base leading-8 text-muted dark:text-muted-night">{ev.description}</p>}
          {ev.intro_images.map((src, i) => (
            <img key={src} src={src} alt={tx('Ảnh giới thiệu {v0} của {title}', { v0: i + 1, title: ev.title })} loading="lazy" className="mx-auto w-full max-w-3xl rounded-xl" />
          ))}
        </div>
      </div>
      {clipped && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-16 h-32 bg-gradient-to-t from-white dark:from-night-surface" />}
      {long && (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
          className="mx-auto mt-4 flex items-center gap-1 text-sm font-semibold underline">
          {open ? tx('Thu gọn') : tx('Xem thêm')} <Icon name="down" className={`h-5 w-5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      )}
    </Panel>
  );
}

// ---------- 3. Artists: square portraits with names, like a line-up poster ----------
function Artists({ artists }) {
  if (!artists.length) return null;
  return (
    <section aria-labelledby="nghe-si">
      <DisplayTitle id="nghe-si" kicker={tx('Line-up')} bold={tx('Nghệ sĩ')} thin={tx('Tham gia biểu diễn')} size="sm" align="center" />
      <ul className="mx-auto mt-9 flex max-w-5xl flex-wrap justify-center gap-8">
        {artists.map((a) => (
          <li key={a.id} className="w-40 text-center sm:w-52">
            <Img sources={artistSources(a)} seed={a.slug} alt={tx('Ảnh {name}', { name: a.name })} className="aspect-square w-full rounded-[1.75rem]" />
            <p className="mt-3 text-xl font-medium">{a.name}</p>
            <p className="text-sm text-muted dark:text-muted-night">{a.genre || (a.is_headliner ? tx('Nghệ sĩ chính') : tx('Khách mời'))}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- 4. Schedule: list of shows (or calendar view) + ticket info per show ----------
function TierRow({ t }) {
  const soldOut = t.seats_available === 0;
  const kind = t.kind === 'standing' ? 'Standing'
    : t.kind === 'seated' ? `Seated${ASSIGNMENT_SHORT[t.assignment] ? ` · ${ASSIGNMENT_SHORT[t.assignment]}` : ''}` : null;
  return (
    <li className="flex items-start justify-between gap-4 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-night-line dark:bg-white/5">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: t.color }} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-bold">{t.name}{kind && ` (${kind})`}</p>
          {t.description && <p className="mt-0.5 text-xs text-muted dark:text-muted-night">{t.description}</p>}
        </div>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <p className={`text-sm font-bold ${accent}`}>{formatPrice(t.price)}</p>
        {soldOut && <span className="rounded-md bg-brand/15 px-2 py-0.5 text-xs font-bold text-[#B00818] dark:text-brand-soft">{tx('Hết vé')}</span>}
      </div>
    </li>
  );
}

function ShowRow({ show, open, onToggle, maxTickets }) {
  const presale = show.sale_state === 'upcoming' && show.member_presale;
  const action = show.sale_state === 'on_sale'
    ? <Link to={`/su-kien/${show.slug}/chon-ghe`} className={`${evBtn} h-11 px-5 text-sm`}>{tx('Mua vé ngay')}</Link>
    : presale?.open
      ? <Link to={`/su-kien/${show.slug}/chon-ghe`} className={`${evBtn} h-11 px-5 text-sm`}>{tx('Mua sớm (thành viên)')}</Link>
    : show.sale_state === 'upcoming'
      ? <span className="rounded-xl bg-neutral-200 px-4 py-2.5 text-sm font-semibold text-muted dark:bg-night-line dark:text-muted-night">
          {presale ? tx('Thành viên mua sớm từ {v0}', { v0: formatDate(presale.opens_at) }) : tx('Mở bán {v0}', { v0: formatDate(show.sale_starts_at) })}
        </span>
      : <span className="rounded-xl bg-neutral-200 px-4 py-2.5 text-sm font-semibold text-muted dark:bg-night-line dark:text-muted-night">{SHOW_STATE_LABEL[show.sale_state]}</span>;
  return (
    <li id={`suat-${show.id}`} className="border-b border-neutral-200 last:border-b-0 dark:border-night-line">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-w-0 items-center gap-2 text-left text-base font-bold">
          <Icon name="down" className={`h-5 w-5 shrink-0 transition-transform ${open ? '' : '-rotate-90'}`} />
          {formatShowTime(show.starts_at, show.ends_at)}
        </button>
        {action}
      </div>
      {open && (
        <div className="px-5 pb-5">
          <p className="mb-3 text-sm text-muted dark:text-muted-night">
            {show.doors_open_at ? tx('Mở cửa {v0} · ', { v0: formatTime(show.doors_open_at) }) : ''}{tx('Tối đa')} {maxTickets} {tx('vé mỗi đơn hàng')}
          </p>
          <p className="mb-3 text-sm font-bold">{tx('Thông tin vé')}</p>
          <ul className="flex flex-col gap-2.5">{show.tiers.map((t) => <TierRow key={t.id} t={t} />)}</ul>
        </div>
      )}
    </li>
  );
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
function CalendarView({ shows, onPick }) {
  const months = useMemo(() => {
    const m = new Map();
    for (const s of shows) {
      const d = parseDT(s.starts_at);
      const k = `${d.getFullYear()}-${d.getMonth()}`;
      if (!m.has(k)) m.set(k, { year: d.getFullYear(), month: d.getMonth(), days: new Map() });
      m.get(k).days.set(d.getDate(), s);
    }
    return [...m.values()];
  }, [shows]);

  return (
    <div className="grid gap-6 p-5 sm:grid-cols-2">
      {months.map(({ year, month, days }) => {
        const first = (new Date(year, month, 1).getDay() + 6) % 7; // Monday is the first column
        const count = new Date(year, month + 1, 0).getDate();
        const cells = [...Array(first).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
        return (
          <div key={`${year}-${month}`}>
            <p className="mb-3 text-center font-bold">{tx('Tháng')} {month + 1}, {year}</p>
            <div className="grid grid-cols-7 gap-1 text-center text-sm">
              {WEEKDAYS.map((w) => <span key={w} className="py-1 text-xs text-muted dark:text-muted-night">{w}</span>)}
              {cells.map((day, i) => {
                const show = day && days.get(day);
                if (!show) return <span key={i} className="py-2 text-muted dark:text-muted-night">{day || ''}</span>;
                return (
                  <button key={i} type="button" onClick={() => onPick(show.id)} aria-label={tx('Suất diễn {v0}', { v0: formatShowTime(show.starts_at, show.ends_at) })}
                    className="rounded-lg bg-brand py-2 font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Schedule({ ev }) {
  const firstOpen = (ev.shows.find((s) => s.sale_state === 'on_sale') || ev.shows[0]).id;
  const [open, setOpen] = useState(() => new Set([firstOpen]));
  const [view, setView] = useState('list');
  const toggle = (id) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const pick = (id) => {
    setView('list');
    setOpen((o) => new Set(o).add(id));
    requestAnimationFrame(() => document.getElementById(`suat-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const seg = (on) => `flex h-9 w-11 items-center justify-center ${on ? 'bg-ink text-white dark:bg-white dark:text-ink' : 'hover:bg-neutral-100 dark:hover:bg-night-line'}`;

  return (
    <div id="lich-dien" className="scroll-mt-40">
      <Panel id="lich-dien-title" kicker={tx('Suất diễn')} title={tx('Lịch diễn')} thin={tx('& hạng vé')} bodyClass=""
        action={(
          <div className="flex overflow-hidden rounded-full border border-neutral-300 dark:border-night-line" role="group" aria-label={tx('Kiểu hiển thị lịch diễn')}>
            <button type="button" aria-pressed={view === 'list'} aria-label={tx('Dạng danh sách')} onClick={() => setView('list')} className={seg(view === 'list')}><Icon name="list" className="h-5 w-5" /></button>
            <button type="button" aria-pressed={view === 'calendar'} aria-label={tx('Dạng lịch')} onClick={() => setView('calendar')} className={seg(view === 'calendar')}><Icon name="calendar" className="h-5 w-5" /></button>
          </div>
        )}>
        {view === 'list' ? (
          <ul>
            {ev.shows.map((s) => (
              <ShowRow key={s.id} show={s} open={open.has(s.id)} onToggle={() => toggle(s.id)} maxTickets={ev.max_tickets_per_order} />
            ))}
          </ul>
        ) : (
          <CalendarView shows={ev.shows} onPick={pick} />
        )}
      </Panel>
    </div>
  );
}

// ---------- 5. Resale tickets (only when the event allows it) ----------
function ResaleSection({ eventKey, multiShow }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [data, setData] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(() => api(`/events/${eventKey}/resale`).then(setData).catch(() => setData(null)), [eventKey]);
  useEffect(() => { load(); }, [load]);
  // Coming from a "#ve-ban-lai" link (homepage): scroll to this section once loaded
  const { hash } = useLocation();
  const opened = Boolean(data?.open);
  useEffect(() => {
    if (opened && hash === '#ve-ban-lai') document.getElementById('ve-ban-lai')?.scrollIntoView({ behavior: 'smooth' });
  }, [opened, hash]);

  if (!data?.open) return null;

  const buy = async (l) => {
    if (!user) { navigate('/dang-nhap', { state: { from: pathname } }); return; }
    setBusyId(l.id);
    setMsg('');
    try {
      const res = await post(`/resale/${l.id}/buy`);
      navigate(`/thong-tin/${res.order_code}`);
    } catch (e) {
      setMsg(e.message);
      setBusyId(null);
      load();
    }
  };

  return (
    <div id="ve-ban-lai" className="scroll-mt-24">
      <Panel id="ve-ban-lai-title" kicker={tx('Lỡ đợt mở bán?')} title={tx('Vé bán lại')} thin={tx('Chính chủ')}>
        <p className="mb-4 text-sm text-muted dark:text-muted-night">
          {tx('Sự kiện cho phép khách bán lại vé, giá không quá')} {data.max_price_pct}{tx('% giá gốc. Người mua nhận vé mới mang tên mình, vé cũ của người bán bị vô hiệu.')}
        </p>
        {msg && <p role="alert" className="mb-4 rounded-xl border border-brand px-4 py-3 text-sm">{msg}</p>}
        {data.listings.length === 0 ? (
          <p className="text-sm text-muted dark:text-muted-night">{tx('Hiện chưa có vé nào được rao bán lại.')}</p>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {data.listings.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-night-line dark:bg-white/5">
                <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: l.color }} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{l.seat_label}</p>
                  <p className="text-xs text-muted dark:text-muted-night">
                    {multiShow && `${formatShowTime(l.show_starts_at)} · `}{l.tier_name} {tx('· giá gốc')} {formatPrice(l.face_price)}
                  </p>
                </div>
                <p className={`text-sm font-bold ${accent}`}>{formatPrice(l.price)}</p>
                {l.mine ? (
                  <span className="text-sm text-muted dark:text-muted-night">{tx('Vé của bạn')}</span>
                ) : (
                  <button type="button" onClick={() => buy(l)} disabled={busyId !== null} className={`${evBtn} h-11 px-5 text-sm disabled:opacity-50`}>
                    {busyId === l.id ? tx('Đang giữ vé…') : tx('Mua vé này')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}

// ---------- 6. Organizer + events by the same organizer ----------
function Organizer({ org, events }) {
  if (!org) return null;
  return (
    <Panel id="ban-to-chuc" kicker={tx('Đơn vị tổ chức')} title={tx('Ban tổ chức')}>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <Img sources={[org.logo_url]} seed={org.slug} alt={`Logo ${org.name}`} className="h-24 w-24 shrink-0 rounded-xl" />
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-lg font-bold">
            {org.name}
            {org.is_verified && <span className={accent} title={tx('Đã xác minh')}><Icon name="verified" className="h-5 w-5" /><span className="sr-only">{tx('(đã xác minh)')}</span></span>}
          </p>
          {org.description && <p className="mt-1 text-sm leading-6 text-muted dark:text-muted-night">{org.description}</p>}
        </div>
      </div>
      {events.length > 0 && (
        <>
          <h3 className="mb-4 mt-6 text-base font-bold">{tx('Sự kiện cùng ban tổ chức')}</h3>
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 md:grid-cols-4">
            {events.slice(0, 4).map((e) => <EventCard key={e.id} event={e} compact />)}
          </div>
        </>
      )}
    </Panel>
  );
}

// ---------- 7. You may also like ----------
// Java recommender first (personal, with a reason per card); the Node API's same-category list otherwise
function Suggestions({ events, slug }) {
  const items = useRecommendations({ exclude: slug, limit: 8, fallback: events });
  if (!items?.length) return null;
  return (
    <section aria-labelledby="goi-y" className="flex flex-col gap-5">
      <DisplayTitle id="goi-y" kicker={tx('Dành cho bạn')} bold={tx('Có thể bạn')} thin={tx('Cũng thích')} size="sm" align="center" />
      <ForYouGrid items={items} />
      <ArrowPill to="/" className="mx-auto">{tx('Xem thêm sự kiện')}</ArrowPill>
    </section>
  );
}

export default function EventDetail() {
  const { key } = useParams();
  const [ev, setEv] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setEv(null);
    setError('');
    api(`/events/${key}`).then((d) => { setEv(d); rememberView(d.slug); }).catch((e) => setError(e.message));
    window.scrollTo(0, 0);
  }, [key]);

  const theme = usePosterTheme(ev ? posterSources(ev) : [], ev?.accent_color);

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/" className="underline">{tx('Về trang chủ')}</Link></p>;
  if (!ev) return <VinylLoader />;

  const vars = theme ? { '--ev': theme.color, '--ev-soft': theme.soft, '--ev-deep': theme.deep, '--ev-on': theme.onColor, '--ev-glow': theme.glow } : undefined;
  const tabs = [
    { id: 've', icon: 'ticket', label: tx('Vé') },
    { id: 'lich-dien', icon: 'calendar', label: tx('Lịch diễn') },
    (ev.description || ev.intro_images.length) && { id: 'gioi-thieu-sec', icon: 'list', label: tx('Giới thiệu') },
    ev.artists.length && { id: 'nghe-si-sec', icon: 'mic', label: tx('Nghệ sĩ') },
  ].filter(Boolean);
  return (
    <article className="relative flex flex-col" style={vars}>
      <Ambient ev={ev} color={theme?.color} />
      <Hero ev={ev} />
      <SectionTabs items={tabs} className="sticky top-4 z-10" />
      <div className="sec-counter mx-auto mt-14 flex w-full max-w-6xl flex-col gap-20">
        <Tickets ev={ev} />
        <MemberPlans plans={ev.member_plans || []} />
        <Schedule key={`s-${ev.slug}`} ev={ev} />
        <div id="gioi-thieu-sec" className="scroll-mt-40"><Intro key={ev.slug} ev={ev} /></div>
        <div id="nghe-si-sec" className="scroll-mt-40"><Artists artists={ev.artists} /></div>
      {ev.allow_resale && <ResaleSection eventKey={ev.slug} multiShow={ev.shows.length > 1} />}
      <Organizer org={ev.organizer} events={ev.same_organizer} />
      <Suggestions events={ev.suggestions} slug={ev.slug} />
      </div>
    </article>
  );
}
