import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, post } from '../api.js';
import Icon from '../components/Icon.jsx';
import SeatMap from '../components/SeatMap.jsx';
import Steps from '../components/Steps.jsx';
import WaitingRoom from '../components/WaitingRoom.jsx';
import { btnPrimary } from '../components/ui.js';
import { formatCountdown, formatDateTime, formatPrice } from '../format.js';
import { byQuantity, quantityHint, quantityUnit } from '../lib/assignment.js';
import { centerSeat, flattenZones } from '../lib/viewRig.js';
import { DIFFICULTY, dropPass, grantPass, loadGhosts, passLeft, rivalName, rivalPurchase, saveGhosts, withGhosts } from '../lib/rush.js';
import useCountdown from '../useCountdown.js';
import { locale, tx } from '../i18n.jsx';
import { VinylLoader } from '../components/Concert.jsx';

const Venue3D = lazy(() => import('../components/Venue3D.jsx'));

const panel = 'rounded-[1.75rem] border border-black/10 bg-white dark:border-white/10 dark:bg-[#1c1c1f]';

// practice: { key, difficulty, onHold(selection), onEnterSelect(), onFail(reason), backTo } turns the page into the
// rush practice mode: same flow and UI, but nothing is held on the server.
export default function SeatSelection({ practice = null }) {
  const params = useParams();
  const key = practice?.key ?? params.key;
  const cfg = DIFFICULTY[practice?.difficulty] || DIFFICULTY.normal;
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState(new Map());   // seated seat id picked -> seat info
  const [standing, setStanding] = useState({});      // standing zone code -> quantity
  const [focus, setFocus] = useState(null);          // code of the zone currently zoomed in
  const [previewId, setPreviewId] = useState(null);  // seat currently previewed in 3D
  const [show3d, setShow3d] = useState(true);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // Ticket rush simulation: 'queue' (waiting room) -> 'select' (timed seat picking) -> 'expired'
  const [gate, setGate] = useState(null);
  const [selSeconds, setSelSeconds] = useState(null);
  const [ghosts, setGhosts] = useState(() => (practice ? new Set() : loadGhosts(key)));
  const [lost, setLost] = useState(0); // practice: seats lost to faster buyers when holding
  const [toasts, setToasts] = useState([]);
  const [viewers, setViewers] = useState(0);

  const load = useCallback(async (initial) => {
    const d = await api(`/events/${key}/seats`);
    if (practice) d.my_order = null; // practice never touches the buyer's real orders
    setData(d);
    if (initial && practice) setGate('queue');
    else if (initial) {
      // Buyers already holding seats skip the queue; others need a valid pass from the waiting room
      const left = passLeft(key);
      if (d.my_order) setGate('select');
      else if (left > 0) { setGate('select'); setSelSeconds(left); }
      else setGate('queue');
    }
    if (initial && d.my_order) {
      // Already holding seats: preselect them for editing
      const mine = new Set(d.my_order.seat_ids);
      const p = new Map();
      const st = {};
      for (const z of d.zones) {
        for (const s of z.seats) {
          if (!mine.has(s[0])) continue;
          if (byQuantity(z)) st[z.zone_code] = (st[z.zone_code] || 0) + 1;
          else p.set(s[0], { id: s[0], label: s[1], zone: z });
        }
      }
      setPicked(p);
      setStanding(st);
    }
    if (initial && !d.my_order && !practice) {
      // Coming from the 3D preview page: preselect a seat (?ghe=) or zoom into a zone (?khu=)
      const wantSeat = Number(sp.get('ghe'));
      const wantZone = sp.get('khu');
      if (wantSeat) {
        for (const z of d.zones) {
          const s = z.seats.find((x) => x[0] === wantSeat && x[4] !== 1);
          if (!s) continue;
          // Zone without specific seat picking: just open it to choose a quantity
          if (!byQuantity(z)) setPicked(new Map([[s[0], { id: s[0], label: s[1], zone: z }]]));
          setFocus(z.zone_code);
        }
      } else if (wantZone && d.zones.some((z) => z.zone_code === wantZone)) {
        setFocus(wantZone);
      }
    }
    return d;
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load(true).catch((e) => setError(e.message));
  }, [load]);

  const max = data?.event.max_tickets_per_order ?? 6;
  const standingTotal = Object.values(standing).reduce((a, b) => a + b, 0);
  const count = picked.size + standingTotal;

  // Zones as the buyer sees them: seats grabbed by simulated rivals count as taken (the 3D scene keeps the raw zones)
  const zones = useMemo(() => (data ? withGhosts(data.zones, ghosts) : []), [data, ghosts]);
  const flat = useMemo(() => (data ? flattenZones(data.zones) : []), [data]);
  const flatById = useMemo(() => new Map(flat.map((f) => [f.id, f])), [flat]);
  const previewSeat = flatById.get(previewId) || null;
  // Opening a zone: preview from its middle (unless the previewed seat is already in that zone)
  useEffect(() => {
    if (!focus) return;
    setPreviewId((cur) => (flatById.get(cur)?.zone_code === focus ? cur : centerSeat(flat, focus)?.id ?? cur));
  }, [focus, flat, flatById]);

  const zoneByCode = useMemo(() => new Map(zones.map((z) => [z.zone_code, z])), [zones]);
  const total =
    [...picked.values()].reduce((sum, p) => sum + p.zone.price, 0) +
    Object.entries(standing).reduce((sum, [code, q]) => sum + q * (zoneByCode.get(code)?.price ?? 0), 0);

  const toggleSeat = (id) => {
    setMsg('');
    const zone = zoneByCode.get(focus);
    const seat = zone?.seats.find((s) => s[0] === id);
    if (seat) setPreviewId(id);
    if (!seat || seat[4] === 1 || byQuantity(zone)) return;
    const next = new Map(picked);
    if (next.has(id)) next.delete(id);
    else if (picked.size + standingTotal >= max) { setMsg(tx('Mỗi đơn hàng được mua tối đa {max} vé', { max })); return; }
    else next.set(id, { id, label: seat[1], zone });
    setPicked(next);
  };

  const setQty = (code, qty) => {
    setMsg('');
    const z = zoneByCode.get(code);
    const free = z.seats.filter((s) => s[4] !== 1).length;
    const others = count - (standing[code] || 0);
    const clamped = Math.max(0, Math.min(qty, free, max - others));
    if (qty > clamped && qty > 0) setMsg(qty > free ? tx('Khu này chỉ còn {free} chỗ', { free }) : tx('Mỗi đơn hàng được mua tối đa {max} vé', { max }));
    setStanding((s) => ({ ...s, [code]: clamped }));
  };

  const submit = async () => {
    setBusy(true);
    setMsg('');
    if (practice) {
      // Simulated hold: a short network delay, and sometimes a faster buyer wins one of the seats
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 1200));
      const ids = [...picked.keys()];
      if (ids.length && Math.random() < cfg.conflict) {
        const gone = ids[Math.floor(Math.random() * ids.length)];
        const label = picked.get(gone).label;
        setGhosts((g) => new Set(g).add(gone));
        setPicked((p) => { const n = new Map(p); n.delete(gone); return n; });
        setLost((n) => n + 1);
        setMsg(tx('Ghế {label} vừa bị người khác giữ trước bạn vài giây. Hãy chọn ghế khác rồi thử lại.', { label }));
        setBusy(false);
        return;
      }
      for (const [code, q] of Object.entries(standing)) {
        const z = zoneByCode.get(code);
        const free = z ? z.seats.filter((st) => st[4] !== 1).length : 0;
        if (q > free) {
          setMsg(tx('Khu {zone_name} chỉ còn {free} chỗ, không đủ {q} vé bạn chọn.', { zone_name: z.zone_name, free, q }));
          setStanding((st) => ({ ...st, [code]: free }));
          setBusy(false);
          return;
        }
      }
      practice.onHold({
        event: data.event, venue: data.venue, total, lost,
        seats: [...picked.values()].map((p) => ({ label: p.label, zone: p.zone.zone_name, tier: p.zone.tier_name, price: p.zone.price, color: p.zone.color })),
        standing: Object.entries(standing).filter(([, q]) => q > 0).map(([code, q]) => {
          const z = zoneByCode.get(code);
          return { zone: z.zone_name, tier: z.tier_name, qty: q, price: z.price, color: z.color };
        }),
      });
      return;
    }
    try {
      const res = await post(`/events/${key}/hold`, {
        seat_ids: [...picked.keys()],
        standing: Object.entries(standing).filter(([, q]) => q > 0).map(([zone_code, quantity]) => ({ zone_code, quantity })),
      });
      dropPass(key);
      navigate(`/thong-tin/${res.order_code}`);
    } catch (err) {
      setMsg(err.message);
      if (err.data?.conflict_seat_ids) {
        const gone = new Set(err.data.conflict_seat_ids);
        setPicked((p) => new Map([...p].filter(([id]) => !gone.has(id))));
        await load(false).catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  };

  const holdLeft = useCountdown(data?.my_order?.seconds_left);
  const selLeft = useCountdown(selSeconds);

  // Selection window ran out before the buyer held any seats
  useEffect(() => {
    if (gate === 'select' && selSeconds != null && selLeft === 0 && !busy) setGate('expired');
  }, [gate, selSeconds, selLeft, busy]);

  const enterFromQueue = useCallback(() => {
    if (practice) { setSelSeconds(cfg.select); practice.onEnterSelect?.(); } else { grantPass(key); setSelSeconds(passLeft(key)); }
    setGate('select');
  }, [key, practice, cfg]);
  const skipQueue = useCallback(() => { setSelSeconds(null); setGate('select'); }, []);
  const requeue = () => {
    dropPass(key);
    setPicked(new Map());
    setStanding({});
    setFocus(null);
    setSelSeconds(null);
    setGate('queue');
  };

  // Simulated rival buyers: grab seats every few seconds, faster while the buyer is still in the queue
  const live = useRef({});
  live.current = { zones, ghosts, focus, picked, gate, mine: data?.my_order?.seat_ids };
  const cap = useMemo(() => {
    if (!data) return 0;
    const free = data.zones.reduce((a, z) => a + z.seats.filter((s) => s[4] === 0).length, 0);
    return Math.floor(free * cfg.cap);
  }, [data, cfg]);
  const announced = useRef(new Map());
  useEffect(() => {
    if (!data || (data.event.sale_state !== 'on_sale' && !practice) || !gate || gate === 'expired') return undefined;
    let timer;
    const toast = (text, tone) => {
      const id = Math.random();
      setToasts((t) => [...t.slice(-2), { id, text, tone }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
    };
    const tick = () => {
      const c = live.current;
      if (c.ghosts.size < cap) {
        const protect = new Set([...c.picked.keys(), ...(c.mine || [])]);
        const buy = rivalPurchase(c.zones, c.ghosts, { focus: c.focus, protect, maxPer: Math.min(4, max) });
        if (buy) {
          const next = new Set(c.ghosts);
          for (const id of buy.ids) next.add(id);
          if (!practice) saveGhosts(key, next);
          setGhosts(next);
          const z = buy.zone;
          if (c.gate === 'select') {
            const free = z.seats.filter((s) => s[4] === 0 && !next.has(s[0])).length;
            const pct = Math.round((free / z.seats.length) * 100);
            const level = free === 0 ? 0 : pct <= 10 ? 10 : pct <= 20 ? 20 : 100;
            const prev = announced.current.get(z.zone_code) ?? 100;
            if (level < prev) {
              announced.current.set(z.zone_code, level);
              toast(level === 0 ? tx('Khu {zone_name} đã hết vé', { zone_name: z.zone_name }) : tx('Khu {zone_name} sắp hết vé, chỉ còn {pct}%', { zone_name: z.zone_name, pct }), 'hot');
            } else if (z.zone_code === c.focus || Math.random() < 0.3) {
              const what = byQuantity(z)
                ? tx('{length} vé khu {zone_name}', { length: buy.ids.length, zone_name: z.zone_name })
                : buy.ids.map((id) => z.seats.find((s) => s[0] === id)?.[1]).join(', ');
              toast(tx('{v0} vừa giữ {what}', { v0: rivalName(), what }));
            }
          }
        }
      }
      setViewers((v) => Math.max(80, Math.round((v || cap * 0.6 + 200) * (0.97 + Math.random() * 0.06))));
      const [lo, hi] = cfg.rivals;
      const wait = live.current.gate === 'queue' ? (lo + Math.random() * (hi - lo)) * 0.45 : lo + Math.random() * (hi - lo);
      timer = setTimeout(tick, wait);
    };
    timer = setTimeout(tick, 1200);
    return () => clearTimeout(timer);
  }, [data, gate === 'expired' || !gate, cap, key, max]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/" className="underline">{tx('Về trang chủ')}</Link></p>;
  if (!data) return <VinylLoader label={tx('Đang tải sơ đồ ghế…')} />;
  if (data.event.sale_state !== 'on_sale' && !practice) {
    return (
      <div>
        <h1 className="font-dot text-5xl leading-none md:text-6xl">{data.event.title}</h1>
        <p className="mt-3 text-base text-muted dark:text-muted-night">{tx('Sự kiện này hiện không mở bán vé.')}</p>
        <Link to={`/su-kien/${data.event.slug}`} className="mt-4 inline-block underline">{tx('Về trang sự kiện')}</Link>
      </div>
    );
  }

  if (gate === 'queue') {
    return (
      <div className="flex flex-col gap-6">
        {practice
          ? <button type="button" onClick={practice.onQuit} className="self-start text-sm underline">{tx('← Dừng luyện tập')}</button>
          : <Link to={`/su-kien/${data.event.slug}`} className="text-sm underline">← {data.event.title}</Link>}
        <WaitingRoom event={data.event} venue={data.venue} zones={zones} onEnter={enterFromQueue}
          onSkip={practice ? null : skipQueue} difficulty={practice?.difficulty} practice={!!practice} />
      </div>
    );
  }

  const focusZone = focus ? zoneByCode.get(focus) : null;
  const focusFree = focusZone ? focusZone.seats.filter((s) => s[4] !== 1).length : 0;

  return (
    <div className="flex flex-col gap-6">
      <Steps current={1} />
      <div>
        {practice
          ? <button type="button" onClick={practice.onQuit} className="text-sm underline">{tx('← Dừng luyện tập')}</button>
          : <Link to={`/su-kien/${data.event.slug}`} className="text-sm underline">← {data.event.title}</Link>}
        <h1 className="mt-1 flex flex-wrap items-center gap-3 font-dot text-5xl leading-none md:text-6xl">{tx('Chọn ghế')}
          {practice && <span className="rounded-lg bg-brand/15 px-2.5 py-1 text-sm font-semibold text-[#B00818] dark:text-brand-soft">{tx('Luyện tập ·')} {cfg.label}</span>}
        </h1>
        <p className="text-sm text-muted dark:text-muted-night">{data.venue.name} · {formatDateTime(data.event.starts_at)}</p>
        {data.event.member_presale && (
          <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-brand/15 px-4 py-1.5 text-sm font-semibold text-[#B00818] dark:text-brand-soft">
            <Icon name="star" className="h-4 w-4" /> {tx('Bạn đang mua sớm nhờ thẻ thành viên')}
          </p>
        )}
      </div>

      {data.my_order && holdLeft > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand/60 bg-brand/5 p-4 text-sm">
          <span>{tx('Bạn đang giữ')} {data.my_order.seat_ids.length} {tx('chỗ, còn')} <b>{formatCountdown(holdLeft)}</b>.</span>
          <Link to={`/thong-tin/${data.my_order.order_code}`} className="font-semibold underline">{tx('Tiếp tục với lượt giữ này')}</Link>
          <span className="text-muted dark:text-muted-night">{tx('Hoặc chọn lại bên dưới để thay thế.')}</span>
        </div>
      )}

      {gate !== 'queue' && !data.my_order && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl bg-[#1c1c1f] px-5 py-3 text-sm text-white">
          {selSeconds != null && (
            <span className={`flex items-center gap-2 font-semibold ${selLeft <= 60 ? 'text-[#FF6B6B]' : ''}`}>
              <Icon name="calendar" className="h-4 w-4" /> {tx('Lượt chọn ghế còn')} <b className="font-mono text-base tabular-nums">{formatCountdown(selLeft)}</b>
            </span>
          )}
          {viewers > 0 && <span className="flex items-center gap-2 text-neutral-300">
            <span className="h-2 w-2 animate-pulse rounded-full bg-[#E53935] motion-reduce:animate-none" aria-hidden="true" />
            {viewers.toLocaleString(locale())} {tx('người đang chọn ghế cùng bạn')}
          </span>}
          {ghosts.size > 0 && <span className="text-neutral-300">{ghosts.size.toLocaleString(locale())} {tx('chỗ vừa được người khác giữ')}</span>}
        </div>
      )}

      <div className="pointer-events-none fixed bottom-4 right-4 z-30 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <p key={t.id} className={`rounded-2xl px-4 py-3 text-sm font-semibold shadow-lg ${t.tone === 'hot' ? 'bg-[#E53935] text-white' : 'bg-[#1c1c1f] text-white'}`}>
            {t.tone === 'hot' ? '🔥 ' : ''}{t.text}
          </p>
        ))}
      </div>

      {gate === 'expired' && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-labelledby="exp-h">
          <div className={`${panel} w-full max-w-md p-7 text-center`}>
            <h2 id="exp-h" className="text-2xl font-bold">{tx('Hết lượt chọn ghế')}</h2>
            <p className="mt-2 text-base text-muted dark:text-muted-night">{tx('Đã hết')} {Math.round(cfg.select / 60)} {tx('phút mà bạn chưa giữ ghế. Lượt của bạn được chuyển cho người tiếp theo trong hàng chờ.')}</p>
            {practice
              ? <button type="button" onClick={() => practice.onFail('select', lost)} autoFocus className={`${btnPrimary} mx-auto mt-6`}>{tx('Xem kết quả')}</button>
              : <button type="button" onClick={requeue} autoFocus className={`${btnPrimary} mx-auto mt-6`}>{tx('Xếp hàng lại')}</button>}
          </div>
        </div>
      )}

      <div className="flex flex-col gap-6 lg:flex-row">
        <section aria-label={tx('Sơ đồ ghế')} className="min-w-0 flex-1 rounded-2xl bg-[#1c1c1f] p-5 text-white">
          {focusZone ? (
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => setFocus(null)}
                className="flex h-11 items-center gap-2 rounded-2xl border border-white/30 px-4 text-sm font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">
                <Icon name="left" className="h-5 w-5" /> {tx('Về sơ đồ tổng')}
              </button>
              <p className="text-base font-semibold">{focusZone.zone_name} <span className="font-normal text-neutral-300">· {focusZone.tier_name} · {formatPrice(focusZone.price)}</span></p>
            </div>
          ) : (
            <p className="mb-3 text-sm text-neutral-300">{tx('Bấm vào một khu để xem và chọn chỗ.')}</p>
          )}

          <SeatMap zones={zones} venue={data.venue} picked={picked} focus={focus} onFocus={setFocus} onToggleSeat={toggleSeat} />

          {focusZone && byQuantity(focusZone) && (
            <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl bg-white/10 p-4">
              <p className="min-w-60 flex-1 text-sm">{quantityHint(focusZone, focusFree)}</p>
              <div className="flex items-center gap-3" role="group" aria-label={tx('Số vé khu {zone_name}', { zone_name: focusZone.zone_name })}>
                <button type="button" aria-label={tx('Giảm một vé')} onClick={() => setQty(focus, (standing[focus] || 0) - 1)}
                  className="h-11 w-11 rounded-2xl border border-white/30 text-xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">−</button>
                <span className="w-8 text-center text-lg font-bold" aria-live="polite">{standing[focus] || 0}</span>
                <button type="button" aria-label={tx('Tăng một vé')} onClick={() => setQty(focus, (standing[focus] || 0) + 1)}
                  className="h-11 w-11 rounded-2xl border border-white/30 text-xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">+</button>
              </div>
            </div>
          )}
        </section>

        <aside className={`${panel} flex h-fit w-full flex-col gap-4 p-6 lg:sticky lg:top-24 lg:w-[26rem] lg:shrink-0`}>
          <section aria-labelledby="pv3d" className="-mx-2 -mt-2">
            <div className="mb-2 flex items-center justify-between gap-2 px-2">
              <h2 id="pv3d" className="text-base font-bold">{tx('Góc nhìn từ ghế')}</h2>
              <button type="button" onClick={() => setShow3d((v) => !v)} aria-expanded={show3d}
                className="text-sm font-semibold underline focus-visible:outline-2 focus-visible:outline-brand">{show3d ? 'Ẩn' : tx('Hiện')}</button>
            </div>
            {show3d && (
              <div className="relative aspect-[16/10] overflow-hidden rounded-2xl bg-black text-white">
                {previewSeat ? (
                  <>
                    <Suspense fallback={<p className="flex h-full items-center justify-center text-sm text-neutral-300">{tx('Đang tải cảnh 3D…')}</p>}>
                      <Venue3D venue={data.venue} event={data.event} zones={data.zones} seats={flat} seat={previewSeat} crowd="full" wheelZoom={false}
                        label={previewSeat.kind === 'standing'
                          ? tx('Góc nhìn 3D từ khu đứng {zone_name}. Kéo để nhìn quanh.', { zone_name: previewSeat.zone_name })
                          : tx('Góc nhìn 3D từ {label}, {zone_name}. Kéo để nhìn quanh.', { label: previewSeat.label, zone_name: previewSeat.zone_name })} />
                    </Suspense>
                    <p className="pointer-events-none absolute left-2 top-2 max-w-[70%] truncate rounded-lg bg-black/60 px-2.5 py-1 text-xs font-semibold backdrop-blur">
                      {previewSeat.kind === 'standing' ? previewSeat.zone_name : previewSeat.label}
                    </p>
                    <Link to={`/su-kien/${data.event.slug}/xem-thu?ghe=${previewSeat.id}`} target={practice ? '_blank' : undefined}
                      className="absolute bottom-2 right-2 flex h-9 items-center gap-1.5 rounded-lg bg-black/60 px-3 text-xs font-semibold backdrop-blur hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-white">
                      <Icon name="eye" className="h-4 w-4" /> {tx('Toàn màn hình')}
                    </Link>
                  </>
                ) : (
                  <p className="flex h-full items-center justify-center p-6 text-center text-sm text-neutral-300">
                    {tx('Bấm vào một khu hoặc một ghế trên sơ đồ để xem sân khấu từ chỗ đó.')}
                  </p>
                )}
              </div>
            )}
          </section>

          <h2 className="text-xl font-bold">{tx('Vé đã chọn (')}{count}/{max})</h2>
          {count === 0 && <p className="text-sm text-muted dark:text-muted-night">{tx('Chưa chọn vé nào. Bấm một khu trên sơ đồ để bắt đầu.')}</p>}

          <ul className="flex flex-col gap-3">
            {[...picked.values()].map((p) => (
              <li key={p.id} className="flex items-start gap-3 rounded-2xl bg-black/[0.04] p-3 dark:bg-white/5">
                <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: p.zone.color }} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold">{p.label}</p>
                  <p className="text-sm text-muted dark:text-muted-night">{p.zone.zone_name} · {p.zone.tier_name}</p>
                  <Link to={`/su-kien/${data.event.slug}/xem-thu?ghe=${p.id}`} target={practice ? '_blank' : undefined} className="mt-1 inline-flex items-center gap-1 text-sm font-semibold underline">
                    <Icon name="eye" className="h-5 w-5" /> {tx('Xem thử Seatmap 3D từ ghế này')}
                  </Link>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{formatPrice(p.zone.price)}</p>
                  <button type="button" onClick={() => setPicked((m) => { const n = new Map(m); n.delete(p.id); return n; })}
                    aria-label={tx('Bỏ ghế {label}', { label: p.label })} className="mt-1 text-sm underline focus-visible:outline-2 focus-visible:outline-brand">{tx('Bỏ')}</button>
                </div>
              </li>
            ))}
            {Object.entries(standing).filter(([, q]) => q > 0).map(([code, q]) => {
              const z = zoneByCode.get(code);
              return (
                <li key={code} className="flex items-start gap-3 rounded-2xl bg-black/[0.04] p-3 dark:bg-white/5">
                  <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: z.color }} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-bold">{z.zone_name}</p>
                    <p className="text-sm text-muted dark:text-muted-night">{z.tier_name} · {q} {quantityUnit(z)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold">{formatPrice(q * z.price)}</p>
                    <button type="button" onClick={() => setQty(code, 0)} aria-label={tx('Bỏ vé khu {zone_name}', { zone_name: z.zone_name })}
                      className="mt-1 text-sm underline focus-visible:outline-2 focus-visible:outline-brand">{tx('Bỏ')}</button>
                  </div>
                </li>
              );
            })}
          </ul>

          {msg && <p role="alert" className="rounded-2xl border border-brand/60 bg-brand/5 px-4 py-3 text-sm">{msg}</p>}

          <div className="flex items-center justify-between text-lg">
            <span>{tx('Tổng cộng')}</span><b>{formatPrice(total)}</b>
          </div>
          <button type="button" onClick={submit} disabled={busy || count === 0} className={`${btnPrimary} w-full disabled:opacity-50`}>
            {busy ? tx('Đang giữ ghế…') : tx('Tiến hành bước tiếp theo')}
          </button>
          <p className="text-sm text-muted dark:text-muted-night">{tx('Ghế được giữ')} {Math.round(cfg.hold / 60)} {tx('phút sau khi bạn bấm nút trên. Bước tiếp theo: điền thông tin người nhận vé.')}</p>
        </aside>
      </div>
    </div>
  );
}
