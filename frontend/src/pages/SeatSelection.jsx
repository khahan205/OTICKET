import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, post } from '../api.js';
import Icon from '../components/Icon.jsx';
import SeatMap from '../components/SeatMap.jsx';
import Steps from '../components/Steps.jsx';
import { btnPrimary } from '../components/ui.js';
import { formatCountdown, formatDateTime, formatPrice } from '../format.js';
import { byQuantity, quantityHint, quantityUnit } from '../lib/assignment.js';
import { centerSeat, flattenZones } from '../lib/viewRig.js';
import useCountdown from '../useCountdown.js';

const Venue3D = lazy(() => import('../components/Venue3D.jsx'));

const panel = 'rounded-2xl border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface';

export default function SeatSelection() {
  const { key } = useParams();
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

  const load = useCallback(async (initial) => {
    const d = await api(`/events/${key}/seats`);
    setData(d);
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
    if (initial && !d.my_order) {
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

  const flat = useMemo(() => (data ? flattenZones(data.zones) : []), [data]);
  const flatById = useMemo(() => new Map(flat.map((f) => [f.id, f])), [flat]);
  const previewSeat = flatById.get(previewId) || null;
  // Opening a zone: preview from its middle (unless the previewed seat is already in that zone)
  useEffect(() => {
    if (!focus) return;
    setPreviewId((cur) => (flatById.get(cur)?.zone_code === focus ? cur : centerSeat(flat, focus)?.id ?? cur));
  }, [focus, flat, flatById]);

  const zoneByCode = useMemo(() => new Map((data?.zones ?? []).map((z) => [z.zone_code, z])), [data]);
  const total =
    [...picked.values()].reduce((sum, p) => sum + p.zone.price, 0) +
    Object.entries(standing).reduce((sum, [code, q]) => sum + q * (zoneByCode.get(code)?.price ?? 0), 0);

  const toggleSeat = (id) => {
    setMsg('');
    const zone = data.zones.find((z) => z.zone_code === focus);
    const seat = zone?.seats.find((s) => s[0] === id);
    if (seat) setPreviewId(id);
    if (!seat || seat[4] === 1 || byQuantity(zone)) return;
    const next = new Map(picked);
    if (next.has(id)) next.delete(id);
    else if (picked.size + standingTotal >= max) { setMsg(`Mỗi đơn hàng được mua tối đa ${max} vé`); return; }
    else next.set(id, { id, label: seat[1], zone });
    setPicked(next);
  };

  const setQty = (code, qty) => {
    setMsg('');
    const z = zoneByCode.get(code);
    const free = z.seats.filter((s) => s[4] !== 1).length;
    const others = count - (standing[code] || 0);
    const clamped = Math.max(0, Math.min(qty, free, max - others));
    if (qty > clamped && qty > 0) setMsg(qty > free ? `Khu này chỉ còn ${free} chỗ` : `Mỗi đơn hàng được mua tối đa ${max} vé`);
    setStanding((s) => ({ ...s, [code]: clamped }));
  };

  const submit = async () => {
    setBusy(true);
    setMsg('');
    try {
      const res = await post(`/events/${key}/hold`, {
        seat_ids: [...picked.keys()],
        standing: Object.entries(standing).filter(([, q]) => q > 0).map(([zone_code, quantity]) => ({ zone_code, quantity })),
      });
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

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/" className="underline">Về trang chủ</Link></p>;
  if (!data) return <p className="text-sm text-muted dark:text-muted-night">Đang tải sơ đồ ghế…</p>;
  if (data.event.sale_state !== 'on_sale') {
    return (
      <div>
        <h1 className="text-2xl font-bold">{data.event.title}</h1>
        <p className="mt-3 text-base text-muted dark:text-muted-night">Sự kiện này hiện không mở bán vé.</p>
        <Link to={`/su-kien/${data.event.slug}`} className="mt-4 inline-block underline">Về trang sự kiện</Link>
      </div>
    );
  }

  const focusZone = focus ? zoneByCode.get(focus) : null;
  const focusFree = focusZone ? focusZone.seats.filter((s) => s[4] !== 1).length : 0;

  return (
    <div className="flex flex-col gap-6">
      <Steps current={1} />
      <div>
        <Link to={`/su-kien/${data.event.slug}`} className="text-sm underline">← {data.event.title}</Link>
        <h1 className="mt-1 text-2xl font-bold">Chọn ghế</h1>
        <p className="text-sm text-muted dark:text-muted-night">{data.venue.name} · {formatDateTime(data.event.starts_at)}</p>
        {data.event.member_presale && (
          <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-brand/15 px-4 py-1.5 text-sm font-semibold text-[#007A33] dark:text-brand-soft">
            <Icon name="star" className="h-4 w-4" /> Bạn đang mua sớm nhờ thẻ thành viên
          </p>
        )}
      </div>

      {data.my_order && holdLeft > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand p-4 text-sm">
          <span>Bạn đang giữ {data.my_order.seat_ids.length} chỗ, còn <b>{formatCountdown(holdLeft)}</b>.</span>
          <Link to={`/thong-tin/${data.my_order.order_code}`} className="font-semibold underline">Tiếp tục với lượt giữ này</Link>
          <span className="text-muted dark:text-muted-night">Hoặc chọn lại bên dưới để thay thế.</span>
        </div>
      )}

      <div className="flex flex-col gap-6 lg:flex-row">
        <section aria-label="Sơ đồ ghế" className="min-w-0 flex-1 rounded-2xl bg-[#161616] p-5 text-white">
          {focusZone ? (
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <button type="button" onClick={() => setFocus(null)}
                className="flex h-11 items-center gap-2 rounded-xl border border-white/30 px-4 text-sm font-semibold hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">
                <Icon name="left" className="h-5 w-5" /> Về sơ đồ tổng
              </button>
              <p className="text-base font-semibold">{focusZone.zone_name} <span className="font-normal text-neutral-300">· {focusZone.tier_name} · {formatPrice(focusZone.price)}</span></p>
            </div>
          ) : (
            <p className="mb-3 text-sm text-neutral-300">Bấm vào một khu để xem và chọn chỗ.</p>
          )}

          <SeatMap zones={data.zones} venue={data.venue} picked={picked} focus={focus} onFocus={setFocus} onToggleSeat={toggleSeat} />

          {focusZone && byQuantity(focusZone) && (
            <div className="mt-4 flex flex-wrap items-center gap-4 rounded-xl bg-white/10 p-4">
              <p className="min-w-60 flex-1 text-sm">{quantityHint(focusZone, focusFree)}</p>
              <div className="flex items-center gap-3" role="group" aria-label={`Số vé khu ${focusZone.zone_name}`}>
                <button type="button" aria-label="Giảm một vé" onClick={() => setQty(focus, (standing[focus] || 0) - 1)}
                  className="h-11 w-11 rounded-xl border border-white/30 text-xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">−</button>
                <span className="w-8 text-center text-lg font-bold" aria-live="polite">{standing[focus] || 0}</span>
                <button type="button" aria-label="Tăng một vé" onClick={() => setQty(focus, (standing[focus] || 0) + 1)}
                  className="h-11 w-11 rounded-xl border border-white/30 text-xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white">+</button>
              </div>
            </div>
          )}
        </section>

        <aside className={`${panel} flex h-fit w-full flex-col gap-4 p-6 lg:sticky lg:top-24 lg:w-[26rem] lg:shrink-0`}>
          <section aria-labelledby="pv3d" className="-mx-2 -mt-2">
            <div className="mb-2 flex items-center justify-between gap-2 px-2">
              <h2 id="pv3d" className="text-base font-bold">Góc nhìn từ ghế</h2>
              <button type="button" onClick={() => setShow3d((v) => !v)} aria-expanded={show3d}
                className="text-sm font-semibold underline focus-visible:outline-2 focus-visible:outline-brand">{show3d ? 'Ẩn' : 'Hiện'}</button>
            </div>
            {show3d && (
              <div className="relative aspect-[16/10] overflow-hidden rounded-xl bg-black text-white">
                {previewSeat ? (
                  <>
                    <Suspense fallback={<p className="flex h-full items-center justify-center text-sm text-neutral-300">Đang tải cảnh 3D…</p>}>
                      <Venue3D venue={data.venue} event={data.event} zones={data.zones} seats={flat} seat={previewSeat} crowd="full" wheelZoom={false}
                        label={`Góc nhìn 3D từ ${previewSeat.label}, ${previewSeat.zone_name}. Kéo để nhìn quanh.`} />
                    </Suspense>
                    <p className="pointer-events-none absolute left-2 top-2 max-w-[70%] truncate rounded-lg bg-black/60 px-2.5 py-1 text-xs font-semibold backdrop-blur">
                      {previewSeat.kind === 'standing' ? previewSeat.zone_name : previewSeat.label}
                    </p>
                    <Link to={`/su-kien/${data.event.slug}/xem-thu?ghe=${previewSeat.id}`}
                      className="absolute bottom-2 right-2 flex h-9 items-center gap-1.5 rounded-lg bg-black/60 px-3 text-xs font-semibold backdrop-blur hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-white">
                      <Icon name="eye" className="h-4 w-4" /> Toàn màn hình
                    </Link>
                  </>
                ) : (
                  <p className="flex h-full items-center justify-center p-6 text-center text-sm text-neutral-300">
                    Bấm vào một khu hoặc một ghế trên sơ đồ để xem sân khấu từ chỗ đó.
                  </p>
                )}
              </div>
            )}
          </section>

          <h2 className="text-xl font-bold">Vé đã chọn ({count}/{max})</h2>
          {count === 0 && <p className="text-sm text-muted dark:text-muted-night">Chưa chọn vé nào. Bấm một khu trên sơ đồ để bắt đầu.</p>}

          <ul className="flex flex-col gap-3">
            {[...picked.values()].map((p) => (
              <li key={p.id} className="flex items-start gap-3 rounded-xl bg-neutral-100 p-3 dark:bg-night-line">
                <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: p.zone.color }} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-base font-bold">{p.label}</p>
                  <p className="text-sm text-muted dark:text-muted-night">{p.zone.zone_name} · {p.zone.tier_name}</p>
                  <Link to={`/su-kien/${data.event.slug}/xem-thu?ghe=${p.id}`} className="mt-1 inline-flex items-center gap-1 text-sm font-semibold underline">
                    <Icon name="eye" className="h-5 w-5" /> Xem thử 3D từ ghế này
                  </Link>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold">{formatPrice(p.zone.price)}</p>
                  <button type="button" onClick={() => setPicked((m) => { const n = new Map(m); n.delete(p.id); return n; })}
                    aria-label={`Bỏ ghế ${p.label}`} className="mt-1 text-sm underline focus-visible:outline-2 focus-visible:outline-brand">Bỏ</button>
                </div>
              </li>
            ))}
            {Object.entries(standing).filter(([, q]) => q > 0).map(([code, q]) => {
              const z = zoneByCode.get(code);
              return (
                <li key={code} className="flex items-start gap-3 rounded-xl bg-neutral-100 p-3 dark:bg-night-line">
                  <span className="mt-1.5 h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: z.color }} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-bold">{z.zone_name}</p>
                    <p className="text-sm text-muted dark:text-muted-night">{z.tier_name} · {q} {quantityUnit(z)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold">{formatPrice(q * z.price)}</p>
                    <button type="button" onClick={() => setQty(code, 0)} aria-label={`Bỏ vé khu ${z.zone_name}`}
                      className="mt-1 text-sm underline focus-visible:outline-2 focus-visible:outline-brand">Bỏ</button>
                  </div>
                </li>
              );
            })}
          </ul>

          {msg && <p role="alert" className="rounded-xl border border-brand px-4 py-3 text-sm">{msg}</p>}

          <div className="flex items-center justify-between text-lg">
            <span>Tổng cộng</span><b>{formatPrice(total)}</b>
          </div>
          <button type="button" onClick={submit} disabled={busy || count === 0} className={`${btnPrimary} w-full disabled:opacity-50`}>
            {busy ? 'Đang giữ ghế…' : 'Tiến hành bước tiếp theo'}
          </button>
          <p className="text-sm text-muted dark:text-muted-night">Ghế được giữ 10 phút sau khi bạn bấm nút trên. Bước tiếp theo: điền thông tin người nhận vé.</p>
        </aside>
      </div>
    </div>
  );
}
