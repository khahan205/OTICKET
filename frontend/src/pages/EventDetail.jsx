import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, post } from '../api.js';
import { useAuth } from '../auth.jsx';
import EventCard from '../components/EventCard.jsx';
import Icon from '../components/Icon.jsx';
import Img from '../components/Img.jsx';
import { btnOutline, btnPrimary } from '../components/ui.js';
import { ASSIGNMENT_SHORT } from '../lib/assignment.js';
import {
  artistSources, bannerSources, formatDate, formatPrice, formatShowTime, formatTime, parseDT,
} from '../format.js';
import { tx, tmap } from '../i18n.jsx';

const accent = 'text-[#007A33] dark:text-brand-soft'; // accent with enough contrast on light backgrounds
const surface = 'border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface';
const disabledBtn = 'flex h-12 w-full items-center justify-center rounded-xl bg-neutral-200 px-5 text-sm font-semibold text-muted dark:bg-night-line dark:text-muted-night';

// Buy button label by sale state
const STATE_LABEL = tmap({
  sold_out: 'Hết vé', closed: 'Đã đóng bán vé', ended: 'Sự kiện đã kết thúc', cancelled: 'Sự kiện đã hủy',
});
const SHOW_STATE_LABEL = tmap({ sold_out: 'Hết vé', closed: 'Đã đóng bán vé', cancelled: 'Sự kiện đã hủy', ended: 'Suất diễn đã kết thúc' });

// Section frame with a title bar (Introduction, Artists, Schedule...)
function Panel({ id, title, action, children, bodyClass = 'p-5' }) {
  return (
    <section aria-labelledby={id} className={`overflow-hidden rounded-2xl ${surface}`}>
      <header className="flex items-center justify-between gap-3 border-b border-neutral-200 bg-neutral-50 px-5 py-3 dark:border-night-line dark:bg-black/20">
        <h2 id={id} className={`text-base font-bold ${accent}`}>{title}</h2>
        {action}
      </header>
      <div className={bodyClass}>{children}</div>
    </section>
  );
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
        on ? 'border-brand bg-brand/15 text-[#007A33] dark:text-brand-soft' : 'border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-line'}`}>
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
    <section aria-labelledby="mua-som" className="rounded-2xl border border-brand/40 bg-gradient-to-r from-brand/10 to-teal-500/10 p-5">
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

// ---------- 1. Ticket card: main info + banner ----------
function Hero({ ev }) {
  const next = ev.shows.find((s) => s.sale_state === 'on_sale' || s.sale_state === 'upcoming') || ev.shows[0];
  const more = ev.shows.length - 1;
  const single = ev.shows.length === 1;
  const presaleShow = ev.shows.find((s) => s.sale_state === 'upcoming' && s.member_presale?.open);
  let action;
  if (ev.sale_state === 'on_sale') {
    action = single
      ? <Link to={`/su-kien/${ev.shows[0].slug}/chon-ghe`} className={`${btnPrimary} h-12 w-full`}>{tx('Mua vé ngay')}</Link>
      : <a href="#lich-dien" className={`${btnPrimary} h-12 w-full`}>{tx('Mua vé ngay')}</a>;
  } else if (presaleShow) {
    action = <Link to={`/su-kien/${presaleShow.slug}/chon-ghe`} className={`${btnPrimary} h-12 w-full`}>{tx('Mua sớm dành cho thành viên')}</Link>;
  } else if (ev.sale_state === 'upcoming') {
    action = (
      <div className="flex flex-col gap-2">
        <p className={disabledBtn}>{tx('Mở bán')} {formatDate(next.sale_starts_at)} · {formatTime(next.sale_starts_at)}</p>
        {next.member_presale && (
          <p className={`text-center text-sm font-semibold ${accent}`}>
            {tx('Thẻ thành viên của bạn được mua sớm từ')} {formatTime(next.member_presale.opens_at)}, {formatDate(next.member_presale.opens_at)}
          </p>
        )}
      </div>
    );
  } else {
    action = <p className={disabledBtn}>{STATE_LABEL[ev.sale_state]}</p>;
  }

  return (
    <header className="relative grid overflow-hidden rounded-3xl lg:grid-cols-[23rem_minmax(0,1fr)]">
      <div className={`flex flex-col gap-4 rounded-t-3xl p-7 lg:rounded-l-3xl lg:rounded-tr-none ${surface}`}>
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-extrabold leading-tight">{ev.title}</h1>
          <FavoriteButton eventId={ev.id} initial={ev.is_favorite} />
        </div>
        <p className={`flex items-start gap-2 text-sm font-semibold ${accent}`}>
          <Icon name="calendar" className="mt-0.5 h-5 w-5 shrink-0" />
          <span>
            {formatShowTime(next.starts_at, next.ends_at)}
            {more > 0 && <span className="font-normal text-muted dark:text-muted-night"> (+ {more} {tx('suất diễn khác)')}</span>}
          </span>
        </p>
        <div className="flex items-start gap-2 text-sm">
          <Icon name="pin" className={`mt-0.5 h-5 w-5 shrink-0 ${accent}`} />
          <div>
            <p className={`font-semibold ${accent}`}>{ev.venue.name}</p>
            {ev.venue.address_line && <p className="text-muted dark:text-muted-night">{ev.venue.address_line}</p>}
          </div>
        </div>
        <div className="mt-auto flex flex-col gap-3 border-t border-neutral-200 pt-5 dark:border-night-line">
          {ev.min_price != null && (
            <a href="#lich-dien" className="flex items-center gap-2 text-base font-bold">
              {tx('Giá từ')} <span className={`text-2xl font-extrabold ${accent}`}>{formatPrice(ev.min_price)}</span>
              <Icon name="right" className="h-5 w-5" />
            </a>
          )}
          {action}
          <Link to={`/su-kien/${next.slug}/xem-thu`} className={`${btnOutline} h-12 w-full text-sm`}><Icon name="eye" className="h-5 w-5" /> {tx('Xem thử 3D')}</Link>
        </div>
      </div>
      <div className="relative min-h-56 overflow-hidden rounded-b-3xl border border-neutral-200 lg:rounded-r-3xl lg:rounded-bl-none lg:border-l-0 dark:border-night-line">
        <Img key={ev.slug} sources={bannerSources(ev)} seed={ev.slug} alt={`Banner ${ev.title}`} className="absolute inset-0 h-full w-full" />
      </div>
      {/* Two round notches and a dashed tear line between the halves, shaping a ticket */}
      <span aria-hidden="true" className="absolute left-[23rem] top-0 hidden h-8 w-8 -translate-x-1/2 -translate-y-1/2 rounded-full page-bg lg:block" />
      <span aria-hidden="true" className="absolute bottom-0 left-[23rem] hidden h-8 w-8 -translate-x-1/2 translate-y-1/2 rounded-full page-bg lg:block" />
      <span aria-hidden="true" className="absolute bottom-6 left-[23rem] top-6 hidden border-l-2 border-dashed border-neutral-300 lg:block dark:border-night-line" />
    </header>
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
    <Panel id="gioi-thieu" title={tx('Giới thiệu')} bodyClass="relative p-5">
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

// ---------- 3. Artists ----------
function Artists({ artists }) {
  const [open, setOpen] = useState(false);
  if (!artists.length) return null;
  const shown = artists.slice(0, 3);
  const rest = artists.length - shown.length;
  const names = shown.map((a) => a.name);
  const text = rest > 0 ? tx('{v0} và {rest} người khác', { v0: names.join(', '), rest })
    : names.length > 1 ? tx('{v0} và {v1}', { v0: names.slice(0, -1).join(', '), v1: names.at(-1) }) : names[0];

  return (
    <Panel id="nghe-si" title={tx('Nghệ sĩ tham gia')} bodyClass="p-5">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center pl-3" aria-hidden="true">
          {shown.map((a) => (
            <Img key={a.slug} sources={artistSources(a)} seed={a.slug} className="-ml-3 h-12 w-12 rounded-full border-2 border-white dark:border-night-surface" />
          ))}
          {rest > 0 && (
            <span className={`-ml-3 flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-neutral-100 text-sm font-bold dark:border-night-surface dark:bg-night-line ${accent}`}>+{rest}</span>
          )}
        </div>
        <p className="min-w-0 flex-1 text-base font-semibold">{text}</p>
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className={`text-sm font-semibold ${accent}`}>
          {open ? tx('Thu gọn') : tx('Xem thêm')}
        </button>
      </div>
      {open && (
        <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {artists.map((a) => (
            <li key={a.id} className="flex items-center gap-3 rounded-xl bg-neutral-100 p-3 dark:bg-night-line">
              <Img sources={artistSources(a)} seed={a.slug} alt={tx('Ảnh {name}', { name: a.name })} className="h-14 w-14 shrink-0 rounded-full" />
              <div className="min-w-0">
                <p className="truncate font-bold">{a.name}</p>
                <p className="text-sm text-muted dark:text-muted-night">{a.genre || (a.is_headliner ? tx('Nghệ sĩ chính') : tx('Khách mời'))}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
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
        {soldOut && <span className="rounded-md bg-brand/15 px-2 py-0.5 text-xs font-bold text-[#007A33] dark:text-brand-soft">{tx('Hết vé')}</span>}
      </div>
    </li>
  );
}

function ShowRow({ show, open, onToggle, maxTickets }) {
  const presale = show.sale_state === 'upcoming' && show.member_presale;
  const action = show.sale_state === 'on_sale'
    ? <Link to={`/su-kien/${show.slug}/chon-ghe`} className={`${btnPrimary} h-11 px-5 text-sm`}>{tx('Mua vé ngay')}</Link>
    : presale?.open
      ? <Link to={`/su-kien/${show.slug}/chon-ghe`} className={`${btnPrimary} h-11 px-5 text-sm`}>{tx('Mua sớm (thành viên)')}</Link>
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
                    className="rounded-lg bg-brand py-2 font-bold text-ink hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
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
    <div id="lich-dien" className="scroll-mt-24">
      <Panel id="lich-dien-title" title={tx('Lịch diễn')} bodyClass=""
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
      <Panel id="ve-ban-lai-title" title={tx('Vé bán lại')}>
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
                  <button type="button" onClick={() => buy(l)} disabled={busyId !== null} className={`${btnPrimary} h-11 px-5 text-sm disabled:opacity-50`}>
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
    <Panel id="ban-to-chuc" title={tx('Ban tổ chức')}>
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
function Suggestions({ events }) {
  if (!events.length) return null;
  return (
    <section aria-labelledby="goi-y" className="flex flex-col gap-5">
      <h2 id="goi-y" className="text-center text-xl font-bold">{tx('Có thể bạn cũng thích')}</h2>
      <div className="grid grid-cols-2 gap-x-5 gap-y-8 md:grid-cols-4">
        {events.map((e) => <EventCard key={e.id} event={e} compact />)}
      </div>
      <Link to="/" className={`${btnPrimary} mx-auto h-12 px-8 text-sm`}>{tx('Xem thêm sự kiện')}</Link>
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
    api(`/events/${key}`).then(setEv).catch((e) => setError(e.message));
    window.scrollTo(0, 0);
  }, [key]);

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/" className="underline">{tx('Về trang chủ')}</Link></p>;
  if (!ev) return <p className="text-sm text-muted dark:text-muted-night">{tx('Đang tải…')}</p>;

  return (
    <article className="mx-auto flex max-w-5xl flex-col gap-6">
      <Hero ev={ev} />
      <Intro key={ev.slug} ev={ev} />
      <Artists artists={ev.artists} />
      <MemberPlans plans={ev.member_plans || []} />
      <Schedule key={`s-${ev.slug}`} ev={ev} />
      {ev.allow_resale && <ResaleSection eventKey={ev.slug} multiShow={ev.shows.length > 1} />}
      <Organizer org={ev.organizer} events={ev.same_organizer} />
      <Suggestions events={ev.suggestions} />
    </article>
  );
}
