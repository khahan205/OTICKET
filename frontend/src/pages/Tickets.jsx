import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, post } from '../api.js';
import Icon from '../components/Icon.jsx';
import Img from '../components/Img.jsx';
import PinDialog from '../components/PinDialog.jsx';
import QrCode from '../components/QrCode.jsx';
import ResellDialog from '../components/ResellDialog.jsx';
import { btnOutline } from '../components/ui.js';
import { bannerSources, formatDateTime, formatPrice, formatShowTime, parseDT } from '../format.js';
import useCountdown from '../useCountdown.js';
import { tx, tmap } from '../i18n.jsx';
import { VinylLoader } from '../components/Concert.jsx';
import { download } from '../lib/jx.js';

const UNLOCK_SECONDS = 300; // after unlocking, tickets lock again after 5 minutes

const STATES = tmap([
  { key: 'all', label: 'Tất cả' },
  { key: 'success', label: 'Thành công' },
  { key: 'processing', label: 'Đang xử lý' },
  { key: 'cancelled', label: 'Đã hủy' },
]);
const STATE_BADGE = tmap({
  success: { label: 'Thành công', cls: 'bg-brand font-bold text-white' },
  processing: { label: 'Đang xử lý', cls: 'bg-brand-soft text-ink' },
  cancelled: { label: 'Đã hủy', cls: 'bg-neutral-300 text-ink dark:bg-night-line dark:text-ice' },
});
const outlineBadge = 'rounded-full border px-3 py-0.5 text-sm';

const isEnded = (o, now) => o.event_status === 'ended' || (o.ends_at || o.starts_at) <= now;

// ---------- Order list (outer view) ----------

function OrderCard({ o, onOpen }) {
  const d = parseDT(o.starts_at);
  const badge = STATE_BADGE[o.state];
  const allResold = o.ticket_count > 0 && o.resold_count === o.ticket_count;
  const clickable = o.state !== 'cancelled';
  const Tag = clickable ? 'button' : 'div';
  return (
    <li>
      <Tag type={clickable ? 'button' : undefined} onClick={clickable ? () => onOpen(o) : undefined}
        className={`group flex w-full overflow-hidden rounded-md border border-neutral-200 bg-white text-left dark:border-night-line dark:bg-night-surface
          ${clickable ? 'transition hover:border-brand/60 hover:shadow-lg hover:shadow-brand/10 focus-visible:outline-2 focus-visible:outline-brand' : 'opacity-80'}`}>
        {/* Date column */}
        <div className="relative flex w-24 shrink-0 flex-col items-center justify-center bg-neutral-100 px-2 py-5 text-center sm:w-32 dark:bg-white/5">
          <span className="text-4xl font-semibold leading-none sm:text-5xl">{d.getDate()}</span>
          <span className="mt-2 text-sm sm:text-base">{tx('Tháng')} {d.getMonth() + 1}</span>
          <span className="mt-1 text-sm sm:text-lg">{d.getFullYear()}</span>
          {/* Ticket notches + tear line */}
          <span className="page-bg absolute -right-2.5 -top-2.5 h-5 w-5 rounded-full" aria-hidden="true" />
          <span className="page-bg absolute -bottom-2.5 -right-2.5 h-5 w-5 rounded-full" aria-hidden="true" />
          <span className="absolute inset-y-3 right-0 border-r-2 border-dashed border-neutral-300 dark:border-night-line" aria-hidden="true" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-4 sm:p-5">
          <h2 className="text-lg font-bold uppercase leading-snug group-hover:text-brand dark:text-brand-soft sm:text-xl">{o.event_title}</h2>
          <div className="flex flex-wrap gap-2">
            <span className={`rounded-full px-3 py-0.5 text-sm font-semibold ${badge.cls}`}>{badge.label}</span>
            {o.state === 'success' && (
              <span className={`${outlineBadge} border-brand text-brand dark:text-brand-soft dark:border-brand-soft dark:text-brand-soft`}>
                {o.kind === 'resale' ? tx('Vé mua lại') : tx('Vé điện tử')}
              </span>
            )}
            {allResold && <span className={`${outlineBadge} border-neutral-400 text-muted dark:text-muted-night`}>{tx('Đã bán lại')}</span>}
          </div>
          <ul className="flex flex-col gap-1.5 text-sm text-muted sm:text-base dark:text-muted-night">
            <li className="flex items-center gap-2.5">
              <Icon name="ticket" className="h-5 w-5 shrink-0" />
              <span>{tx('Mã đơn:')} {o.order_code}</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Icon name="calendar" className="h-5 w-5 shrink-0" />
              <span>{formatShowTime(o.starts_at, o.ends_at)}</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Icon name="pin" className="mt-0.5 h-5 w-5 shrink-0" />
              <span>
                {o.venue_name}
                {(o.venue_address || o.venue_city) && (
                  <span className="block">{[o.venue_address, o.venue_city].filter(Boolean).join(', ')}</span>
                )}
              </span>
            </li>
          </ul>
          {o.state === 'success' && (
            <span className="mt-1 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-brand dark:text-brand-soft">
              <Icon name="lock" className="h-4 w-4" /> {tx('Nhập mã PIN để xem vé')}
            </span>
          )}
          {o.state === 'processing' && (
            <span className="mt-1 inline-flex items-center gap-1 self-start text-sm font-semibold text-brand dark:text-brand-soft">
              {tx('Tiếp tục thanh toán')} <Icon name="right" className="h-4 w-4" />
            </span>
          )}
        </div>
      </Tag>
    </li>
  );
}

// ---------- Order details (after entering the PIN) ----------

const isListed = (t) => t.listing && (t.listing.status === 'active' || t.listing.status === 'held');
const METHOD_LABEL = tmap({ card: 'Thẻ ngân hàng', ewallet: 'Ví điện tử', bank_transfer: 'Chuyển khoản (QR)', vnpay: 'VNPay' });
const panel = 'rounded-md border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface';
const cellHead = 'bg-neutral-100 font-semibold dark:bg-black/25';
const cell = 'border border-neutral-200 px-4 py-3.5 dark:border-night-line';

function Field({ label, children }) {
  return (
    <div>
      <dt className="text-sm font-semibold">{label}</dt>
      <dd className="mt-0.5 font-bold text-brand dark:text-brand-soft">{children}</dd>
    </div>
  );
}

// One ticket in the big card: info on the left, QR code on the right
function TicketItem({ t, order, upcoming, onResell, onStopResell, stopping }) {
  const listed = isListed(t);
  const usable = upcoming && t.status === 'valid';
  const tag = listed ? tx('Đang rao bán') : { valid: usable ? tx('Hợp lệ') : tx('Đã diễn ra'), used: tx('Đã sử dụng'), cancelled: tx('Đã hủy'), resold: tx('Đã bán lại') }[t.status];
  return (
    <li className="relative grid gap-6 border-t-2 border-dashed border-neutral-300 px-5 py-6 sm:grid-cols-[1fr_auto] dark:border-night-line">
      <span className="page-bg absolute -left-3 -top-3 h-6 w-6 rounded-full" aria-hidden="true" />
      <span className="page-bg absolute -right-3 -top-3 h-6 w-6 rounded-full" aria-hidden="true" />
      <dl className="grid content-start gap-4 sm:grid-cols-2">
        <Field label={tx('Số ghế / vị trí')}>{t.seat_label}</Field>
        <Field label="Khu">{t.zone_name}</Field>
        <Field label={tx('Loại vé')}>{t.tier_name} · {formatPrice(t.unit_price)}</Field>
        <Field label={tx('Trạng thái vé')}>
          <span className={usable && !listed ? '' : 'text-muted dark:text-muted-night'}>{tag}</span>
        </Field>
        <div className="sm:col-span-2">
          <Field label={tx('Thời gian')}>{formatShowTime(order.starts_at, order.ends_at)}</Field>
        </div>
        {t.holder_name && (
          <div className="sm:col-span-2">
            <Field label={tx('Chủ vé')}>
              {t.holder_name}{t.holder_id_masked && <span className="font-normal text-muted dark:text-muted-night"> · CCCD {t.holder_id_masked}</span>}
            </Field>
          </div>
        )}
        {usable && (
          <Link to={`/su-kien/${order.event_slug}/xem-thu?ghe=${t.seat_id}&ve=1`} className="inline-flex items-center gap-1 self-start text-sm font-semibold underline">
            <Icon name="eye" className="h-5 w-5" /> {tx('Xem thử góc nhìn 3D')}
          </Link>
        )}
      </dl>

      <div className="flex flex-col items-center justify-center gap-3 sm:w-56">
        {usable && listed ? (
          <>
            <p className="text-center text-sm text-muted dark:text-muted-night">{tx('Đang rao bán với giá')}</p>
            <p className="text-2xl font-extrabold">{formatPrice(t.listing.price)}</p>
            <p className="text-center text-xs text-muted dark:text-muted-night">{tx('Mã QR bị khóa trong lúc rao bán')}</p>
            {t.listing.status === 'held' ? (
              <p className="text-center text-sm text-muted dark:text-muted-night">{tx('Đang có người mua thanh toán…')}</p>
            ) : (
              <button type="button" onClick={() => onStopResell(t)} disabled={stopping} className={`${btnOutline} h-11 w-full text-sm disabled:opacity-50`}>
                {stopping ? tx('Đang xử lý…') : tx('Ngừng rao bán')}
              </button>
            )}
          </>
        ) : usable && t.code ? (
          <>
            <QrCode value={t.code} size={180} label={tx('Mã QR của vé {seat_label}, {event_title}', { seat_label: t.seat_label, event_title: order.event_title })} />
            <p className="text-center text-xs text-muted dark:text-muted-night">{tx('Tăng độ sáng màn hình khi quét')}</p>
            {t.resale && (
              <button type="button" onClick={() => onResell(t)} className={`${btnOutline} h-11 w-full text-sm`}>{tx('Bán lại vé này')}</button>
            )}
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 text-center text-sm text-muted dark:text-muted-night">
            <span className="flex h-24 w-24 items-center justify-center rounded-2xl bg-neutral-100 dark:bg-night-line" aria-hidden="true">
              <Icon name="lock" className="h-10 w-10" />
            </span>
            {t.status === 'resold'
              ? (t.listing?.status === 'sold' ? tx('Đã bán lại với giá {price}', { price: formatPrice(t.listing.price) }) : tx('Đã bán lại'))
              : t.status === 'cancelled' ? tx('Vé đã hủy') : t.status === 'used' ? tx('Vé đã sử dụng') : tx('Sự kiện đã diễn ra')}
          </div>
        )}
      </div>
    </li>
  );
}

function InfoTable({ icon, title, rows }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="flex items-center gap-2 text-base font-bold"><Icon name={icon} className="h-5 w-5" /> {title}</h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <th scope="row" className={`${cell} ${cellHead} w-1/3 text-left sm:w-1/4`}>{k}</th>
                <td className={`${cell} break-all`}>{v || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function OrderDetail({ data, onLock, onChanged, onDownload }) {
  const { order, tickets, items, now } = data;
  const left = Math.max(useCountdown(UNLOCK_SECONDS), 0);
  const [reselling, setReselling] = useState(null);
  const [stoppingId, setStoppingId] = useState(null);
  const [pdf, setPdf] = useState({ busy: false, msg: '' });
  const closeResell = useCallback(() => setReselling(null), []);
  const upcoming = !isEnded(order, now);
  const subtotal = items.reduce((s, i) => s + Number(i.amount), 0);

  useEffect(() => {
    const t = setTimeout(onLock, UNLOCK_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [onLock]);

  const printable = tickets.some((t) => t.code);
  const getPdf = async () => {
    setPdf({ busy: true, msg: '' });
    try { await onDownload(); setPdf({ busy: false, msg: '' }); } catch (e) { setPdf({ busy: false, msg: e.message }); }
  };

  // After listing / unlisting: lock the tickets and reload the list (the QR code must be reopened with the PIN)
  const stopResell = async (t) => {
    setStoppingId(t.id);
    let msg = tx('Đã ngừng rao bán. Nhập lại mã PIN để xem mã QR của vé.');
    try { await post(`/tickets/${t.id}/resell/cancel`); } catch (e) { msg = e.message; }
    onChanged(msg);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-7">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onLock} className={`${btnOutline} h-11 gap-2 text-sm`}>
          <Icon name="left" className="h-5 w-5" /> {tx('Vé của tôi')}
        </button>
        {printable && (
          <button type="button" onClick={getPdf} disabled={pdf.busy} className={`${btnOutline} h-11 gap-2 text-sm disabled:opacity-60`}>
            <Icon name="ticket" className="h-5 w-5" /> {pdf.busy ? tx('Đang tạo PDF…') : tx('Tải vé PDF')}
          </button>
        )}
        <span className="ml-auto inline-flex items-center gap-2 text-sm text-muted dark:text-muted-night">
          <Icon name="lock" className="h-4 w-4" /> {tx('Tự khóa sau')} {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
      </div>

      {pdf.msg && <p role="alert" className="-mt-4 text-sm font-semibold text-red-600 dark:text-red-400">{pdf.msg}</p>}

      {/* Ticket card: event name, banner, each ticket with its QR code */}
      <article className={`${panel} overflow-hidden`}>
        <h1 className="px-5 pb-3 pt-5 text-lg font-extrabold uppercase sm:text-xl">{order.event_title}</h1>
        <div className="px-5 pb-5">
          <Img sources={bannerSources({ poster_url: order.poster_url, slug: order.event_slug })} seed={order.event_slug}
            alt={order.event_title} className="aspect-video w-full rounded-xl" />
          <p className="mt-3 flex items-start gap-2 text-sm text-muted dark:text-muted-night">
            <Icon name="pin" className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{order.venue_name}{(order.venue_address || order.venue_city) && ` · ${[order.venue_address, order.venue_city].filter(Boolean).join(', ')}`}</span>
          </p>
        </div>
        <ul>
          {tickets.map((t) => (
            <TicketItem key={t.id} t={t} order={order} upcoming={upcoming} onResell={setReselling}
              onStopResell={stopResell} stopping={stoppingId === t.id} />
          ))}
        </ul>
      </article>

      {/* Order information */}
      <div className={`${panel} flex flex-col gap-7 p-5`}>
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-base font-bold"><Icon name="ticket" className="h-5 w-5" /> {tx('Đơn hàng:')} {order.order_code}</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] border-collapse text-left text-sm">
              <thead>
                <tr>
                  <th scope="col" className={`${cell} ${cellHead}`}>{tx('Ngày tạo đơn')}</th>
                  <th scope="col" className={`${cell} ${cellHead}`}>{tx('Phương thức thanh toán')}</th>
                  <th scope="col" className={`${cell} ${cellHead}`}>{tx('Tình trạng đơn hàng')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={cell}>{formatDateTime(order.created_at)}</td>
                  <td className={cell}>{METHOD_LABEL[order.payment_method] || (order.total_amount ? tx('Thanh toán trực tuyến') : tx('Miễn phí'))}</td>
                  <td className={`${cell} font-semibold text-brand dark:text-brand-soft`}>
                    {tx('Thành công')}{order.kind === 'resale' && <span className="font-normal text-muted dark:text-muted-night"> {tx('· Vé mua lại')}</span>}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <InfoTable icon="user" title={tx('Thông tin người mua')} rows={[
          [tx('Tên'), order.buyer_name], ['Email', order.buyer_email], [tx('Số điện thoại'), order.buyer_phone],
        ]} />

        <InfoTable icon="verified" title={tx('Thông tin chủ vé (vé chính chủ)')} rows={[
          [tx('Họ tên'), order.holder_name], ['Email', order.holder_email], [tx('Số điện thoại'), order.holder_phone], ['CCCD', order.holder_id_masked],
        ]} />

        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-base font-bold"><Icon name="list" className="h-5 w-5" /> {tx('Thông tin đơn hàng')}</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[30rem] border-collapse text-sm">
              <thead>
                <tr>
                  <th scope="col" className={`${cell} ${cellHead} text-left`}>{tx('Loại vé')}</th>
                  <th scope="col" className={`${cell} ${cellHead} text-center`}>{tx('Số lượng')}</th>
                  <th scope="col" className={`${cell} ${cellHead} text-right`}>{tx('Thành tiền')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={`${i.tier_name}-${i.unit_price}`}>
                    <td className={cell}>
                      <p className="font-semibold">{i.tier_name}</p>
                      <p className="text-muted dark:text-muted-night">{formatPrice(i.unit_price)}</p>
                    </td>
                    <td className={`${cell} text-center`}>{i.quantity}</td>
                    <td className={`${cell} text-right`}>{formatPrice(i.amount)}</td>
                  </tr>
                ))}
                <tr>
                  <th scope="row" colSpan={2} className={`${cell} ${cellHead} text-left`}>{tx('Tổng tạm tính')}</th>
                  <td className={`${cell} ${cellHead} text-right`}>{formatPrice(subtotal)}</td>
                </tr>
                {subtotal !== Number(order.total_amount) && (
                  <tr>
                    <th scope="row" colSpan={2} className={`${cell} ${cellHead} text-left font-normal`}>{tx('Phí / giảm giá')}</th>
                    <td className={`${cell} ${cellHead} text-right`}>{formatPrice(Number(order.total_amount) - subtotal)}</td>
                  </tr>
                )}
                <tr>
                  <th scope="row" colSpan={2} className={`${cell} ${cellHead} text-left text-base`}>{tx('Tổng tiền')}</th>
                  <td className={`${cell} ${cellHead} text-right text-base font-extrabold text-brand dark:text-brand-soft`}>{formatPrice(order.total_amount)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {reselling && (
        <ResellDialog key={reselling.id} ticket={{ ...reselling, event_title: order.event_title }} onClose={closeResell}
          onDone={() => { setReselling(null); onChanged(tx('Đã đăng bán lại vé. Mã QR của vé bị khóa trong lúc rao bán.')); }} />
      )}
    </div>
  );
}

// ---------- Trang ----------

export default function Tickets() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [state, setState] = useState('all');
  const [period, setPeriod] = useState('upcoming'); // upcoming | ended
  const [opening, setOpening] = useState(null);     // order waiting for the PIN
  const [unlocked, setUnlocked] = useState(null);   // { order, tickets, now } after the correct PIN
  const [msg, setMsg] = useState('');
  // PIN kept in memory only while the order is unlocked (5 minutes at most), for the PDF download
  const pinRef = useRef('');

  const load = useCallback(() => api('/tickets').then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  const lock = useCallback(() => { pinRef.current = ''; setUnlocked(null); window.scrollTo({ top: 0 }); }, []);
  const closePin = useCallback(() => setOpening(null), []);
  const changed = useCallback((m) => { pinRef.current = ''; setUnlocked(null); setMsg(m); load(); }, [load]);

  const open = (o) => {
    setMsg('');
    if (o.state === 'processing') navigate(`/thanh-toan/${o.order_code}`);
    else if (o.state === 'success') setOpening(o);
  };

  const unlock = async (pin) => {
    const res = await post('/tickets/unlock', { order_code: opening.order_code, pin });
    pinRef.current = pin;
    setOpening(null);
    setUnlocked({ ...res, order: { ...res.order, poster_url: opening.poster_url } });
    window.scrollTo({ top: 0 });
  };

  if (error) return <p role="alert" className="text-base">{error}</p>;
  if (!data) return <VinylLoader label={tx('Đang tải…')} />;

  const downloadPdf = () => download('/tickets/pdf', {
    body: { order_code: unlocked.order.order_code, pin: pinRef.current },
    filename: `ve-${unlocked.order.order_code}.pdf`,
  });

  if (unlocked) return <OrderDetail data={unlocked} onLock={lock} onChanged={changed} onDownload={downloadPdf} />;

  const list = data.orders
    .filter((o) => state === 'all' || o.state === state)
    .filter((o) => (period === 'ended') === isEnded(o, data.now));
  if (period === 'ended') list.reverse(); // ended: newest first

  const pill = (on) =>
    `h-10 flex-1 rounded-full px-4 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-brand ${
      on ? 'bg-brand text-white shadow-md shadow-brand/25'
         : 'bg-neutral-200 text-muted hover:bg-neutral-300 dark:bg-night-line dark:text-muted-night dark:hover:bg-white/15'}`;
  const sub = (on) =>
    `relative pb-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
      on ? 'after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand' : 'text-muted dark:text-muted-night'}`;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <h1 className="border-b border-neutral-200 pb-4 text-3xl font-extrabold dark:border-night-line">{tx('Vé của tôi')}</h1>

      <div className="grid grid-cols-2 gap-3 sm:flex" role="group" aria-label={tx('Lọc theo trạng thái đơn')}>
        {STATES.map((s) => (
          <button key={s.key} type="button" aria-pressed={state === s.key} onClick={() => setState(s.key)} className={pill(state === s.key)}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="flex justify-center gap-10" role="group" aria-label={tx('Lọc theo thời gian')}>
        <button type="button" aria-pressed={period === 'upcoming'} onClick={() => setPeriod('upcoming')} className={sub(period === 'upcoming')}>{tx('Sắp diễn ra')}</button>
        <button type="button" aria-pressed={period === 'ended'} onClick={() => setPeriod('ended')} className={sub(period === 'ended')}>{tx('Đã kết thúc')}</button>
      </div>

      {msg && <p role="status" className="rounded-xl border border-brand px-4 py-3 text-sm">{msg}</p>}

      {list.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center text-muted dark:text-muted-night">
          <Icon name="ticket" className="h-12 w-12" />
          <p className="text-base">{tx('Bạn chưa có vé nào ở mục này.')}</p>
          <Link to="/" className="font-semibold text-brand dark:text-brand-soft underline">{tx('Khám phá sự kiện')}</Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-4">
          {list.map((o) => <OrderCard key={o.order_code} o={o} onOpen={open} />)}
        </ul>
      )}

      {opening && (
        <PinDialog key={opening.order_code} title={tx('Xem vé')} subtitle={tx('{event_title} · Đơn {order_code}', { event_title: opening.event_title, order_code: opening.order_code })}
          hasPin={data.has_pin} onClose={closePin} onUnlock={unlock}
          onPinCreated={() => setData((d) => ({ ...d, has_pin: true }))} />
      )}
    </div>
  );
}
