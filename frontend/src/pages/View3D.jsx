import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';
import Venue3D from '../components/Venue3D.jsx';
import { boundsOf, stageBounds, stageShapes, toPath, unionBounds, zoneOutline } from '../lib/geometry.js';
import { centerSeat, flattenZones, nearestSeat, neighbor } from '../lib/viewRig.js';
import { STICK_COLORS, defaultStickColor } from '../lib/venueScene.js';
import { formatPrice } from '../format.js';
import { tx } from '../i18n.jsx';

const panel = 'rounded-2xl border border-white/20 bg-ink/75 backdrop-blur';
const btn = 'flex h-12 items-center justify-center rounded-xl border border-white/25 px-4 text-sm font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40 disabled:hover:bg-transparent';

// Top-down minimap (zones in their real shapes); click to change seats
function MiniMap({ zones, venue, seats, seat, onPick }) {
  const shapes = useMemo(() => zones.map((z) => ({ code: z.zone_code, color: z.color, path: toPath(zoneOutline(z)) })), [zones]);
  const stage = useMemo(() => stageShapes(venue), [venue]);
  const view = useMemo(() => {
    let b = stageBounds(venue);
    for (const z of zones) b = unionBounds(b, boundsOf(zoneOutline(z)));
    return { x: b.minX - 2, y: b.minY - 2, w: b.maxX - b.minX + 4, h: b.maxY - b.minY + 4 };
  }, [zones, venue]);
  const r = Math.max(view.w, view.h) / 45;

  const click = (e) => {
    const svg = e.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    const s = nearestSeat(seats, p.x, p.y);
    if (s) onPick(s);
  };

  return (
    <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} onClick={click} role="group"
      aria-label={tx('Sơ đồ nhỏ nhìn từ trên xuống, bấm để đổi chỗ ngồi')} className="h-36 w-full cursor-pointer">
      {stage.rects.map((s, i) => <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} fill="#3a3a44" />)}
      {stage.diamonds.map((d, i) => (d.shape === 'round'
        ? <circle key={i} cx={d.x} cy={d.y} r={d.r} fill="#3a3a44" />
        : <path key={i} d={`M${d.x} ${d.y - d.r}L${d.x + d.r} ${d.y}L${d.x} ${d.y + d.r}L${d.x - d.r} ${d.y}Z`} fill="#3a3a44" />))}
      {stage.features.map((f, i) => <rect key={i} x={f.x} y={f.y} width={f.w} height={f.h} fill="#2a2a30" />)}
      {shapes.map((z) => <path key={z.code} d={z.path} fill={z.color} fillOpacity="0.8" />)}
      <circle cx={seat.x} cy={seat.y} r={r} fill="#E20A21" stroke="#fff" strokeWidth={r * 0.3} />
    </svg>
  );
}

export default function View3D() {
  const { key } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [crowd, setCrowd] = useState('full');
  const [effects, setEffects] = useState({ sticks: true, stickColor: STICK_COLORS[0].hex, show: true });
  const viewRef = useRef(null);

  useEffect(() => {
    api(`/events/${key}/seats`).then((d) => {
      setData(d);
      setEffects((e) => ({ ...e, stickColor: defaultStickColor(d.venue) }));
    }).catch((e) => setError(e.message));
  }, [key]);

  const seats = useMemo(() => (data ? flattenZones(data.zones) : []), [data]);
  const byId = useMemo(() => new Map(seats.map((s) => [s.id, s])), [seats]);
  const wanted = Number(params.get('ghe'));
  const seat = byId.get(wanted) || (data?.zones[0] ? centerSeat(seats, data.zones[0].zone_code) : null);

  // Opened from "My tickets": only review your own seat, no buy button; the back button returns to My tickets
  const fromTicket = params.get('ve') === '1';
  const [mySeatId] = useState(() => Number(params.get('ghe'))); // the seat on the ticket, kept when moving to other seats
  const pick = (s) => setParams(fromTicket ? { ghe: String(s.id), ve: '1' } : { ghe: String(s.id) }, { replace: true });
  const nb = useMemo(() => {
    if (!seat) return {};
    return { front: neighbor(seats, seat, 'front'), back: neighbor(seats, seat, 'back'), left: neighbor(seats, seat, 'left'), right: neighbor(seats, seat, 'right') };
  }, [seats, seat]);

  const eventPath = data ? `/su-kien/${data.event.slug}` : '/';
  const backPath = fromTicket ? '/ve-cua-toi' : eventPath;
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') navigate(backPath); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate, backPath]);

  const shell = 'fixed inset-0 z-50 overflow-hidden bg-black text-white';
  if (error) return <div className={`${shell} flex items-center justify-center p-8`}><p role="alert" className="text-lg">{error}. <Link to="/" className="underline">{tx('Về trang chủ')}</Link></p></div>;
  if (!data || !seat) return <div className={`${shell} flex items-center justify-center`}><p>{tx('Đang tải cảnh 3D…')}</p></div>;

  const onSale = data.event.sale_state === 'on_sale';
  const sold = seat.st === 1;
  const buyTo = seat.kind === 'standing'
    ? `${eventPath}/chon-ghe?khu=${seat.zone_code}`
    : `${eventPath}/chon-ghe?ghe=${seat.id}`;
  const dirs = [
    ['front', tx('Ghế phía trước')], ['back', tx('Ghế phía sau')], ['left', tx('Sang trái')], ['right', tx('Sang phải')],
  ];

  return (
    <div className={shell}>
      <Venue3D ref={viewRef} venue={data.venue} event={data.event} zones={data.zones} seats={seats} seat={seat} crowd={crowd} effects={effects}
        label={tx('Góc nhìn 3D từ ghế {label}, {zone_name}, {title}. Kéo chuột hoặc dùng phím mũi tên để nhìn quanh.', { label: seat.kind === 'standing' ? tx('Vé đứng') : seat.label, zone_name: seat.zone_name, title: data.event.title })} />

      {/* Top left: current seat */}
      <div className={`${panel} absolute left-4 top-4 flex max-w-[calc(100%-2rem)] items-center gap-3 p-3 pr-5 md:left-8 md:top-6`}>
        <Link to={backPath} aria-label={fromTicket ? tx('Quay lại Vé của tôi') : tx('Quay lại trang sự kiện')} className={`${btn} w-12 shrink-0 px-0`}><Icon name="left" /></Link>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold">{seat.kind === 'standing' ? tx('Khu đứng {zone}', { zone: seat.zone_name }) : `${tx('Ghế')} ${seat.label}`}</h1>
          <p className="truncate text-sm text-neutral-300">{seat.zone_name} · {seat.tier_name} · {formatPrice(seat.price)}{fromTicket && seat.id === mySeatId ? tx(' · Ghế của bạn') : sold ? tx(' · Đã có người') : ''}</p>
          <p className="truncate text-xs text-neutral-400">{data.event.title}</p>
        </div>
      </div>

      {/* Top right: exit + minimap */}
      <div className="absolute right-4 top-4 flex flex-col items-end gap-3 md:right-8 md:top-6">
        <Link to={backPath} className={`${btn} ${panel}`}>{tx('Thoát')}</Link>
        <div className={`${panel} hidden w-56 p-3 md:block`}>
          <MiniMap zones={data.zones} venue={data.venue} seats={seats} seat={seat} onPick={pick} />
        </div>
      </div>

      {/* Zone picker */}
      <nav aria-label={tx('Chọn khu')} className="absolute left-4 top-28 flex max-w-[calc(100%-2rem)] gap-2 overflow-x-auto md:left-1/2 md:top-6 md:max-w-[40%] md:-translate-x-1/2">
        {data.zones.map((z) => (
          <button key={z.zone_code} type="button" aria-pressed={seat.zone_code === z.zone_code}
            onClick={() => pick(centerSeat(seats, z.zone_code))}
            className={`${btn} ${panel} shrink-0 ${seat.zone_code === z.zone_code ? '!border-brand !bg-brand !text-white' : ''}`}>
            {z.zone_name}
          </button>
        ))}
      </nav>

      {/* Bottom control bar */}
      <div className="absolute bottom-4 left-1/2 flex w-[calc(100%-2rem)] max-w-4xl -translate-x-1/2 flex-col items-center gap-3 md:bottom-8">
        <div className={`${panel} flex flex-wrap items-center justify-center gap-2 p-3`}>
          {dirs.map(([d, text]) => (
            <button key={d} type="button" disabled={!nb[d]} onClick={() => pick(nb[d])} className={btn}>{text}</button>
          ))}
          <span className="mx-1 hidden h-8 w-px bg-white/25 md:block" aria-hidden="true" />
          <button type="button" aria-pressed={crowd === 'full'} onClick={() => setCrowd((c) => (c === 'full' ? 'sold' : 'full'))}
            className={`${btn} ${crowd === 'full' ? '!border-brand' : ''}`}>{tx('Khán giả đông')}</button>
          <button type="button" aria-pressed={effects.show} onClick={() => setEffects((e) => ({ ...e, show: !e.show }))}
            className={`${btn} ${effects.show ? '!border-brand' : ''}`}>{tx('Hiệu ứng sân khấu')}</button>
          <button type="button" onClick={() => viewRef.current?.reset()} className={btn}>{tx('Đặt lại góc nhìn')}</button>
        </div>
        <div role="group" aria-label={tx('Lightstick của khán giả')} className={`${panel} flex flex-wrap items-center justify-center gap-2 px-3 py-2`}>
          <span className="text-sm font-semibold">Lightstick</span>
          {STICK_COLORS.map((c) => {
            const on = effects.sticks && !effects.auto && effects.stickColor === c.hex;
            return (
              <button key={c.hex} type="button" aria-pressed={on} aria-label={tx('Lightstick màu {name}', { name: c.name })} title={c.name}
                onClick={() => setEffects((e) => ({ ...e, sticks: true, auto: false, stickColor: c.hex }))}
                className={`h-9 w-9 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-white ${on ? 'border-white scale-110' : 'border-white/20'}`}
                style={{ background: c.hex, boxShadow: on ? `0 0 14px ${c.hex}` : 'none' }} />
            );
          })}
          <button type="button" aria-pressed={Boolean(effects.auto)} title={tx('Màu đèn sân khấu và lightstick tự chuyển đổi')}
            onClick={() => setEffects((e) => ({ ...e, sticks: true, auto: !e.auto }))}
            className={`h-9 rounded-lg border px-3 text-sm font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white ${effects.auto ? 'border-brand' : 'border-white/25'}`}>
            {tx('Tự đổi màu')}
          </button>
          <button type="button" aria-pressed={!effects.sticks} onClick={() => setEffects((e) => ({ ...e, sticks: !e.sticks }))}
            className="h-9 rounded-lg border border-white/25 px-3 text-sm font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white">
            {effects.sticks ? tx('Tắt') : tx('Bật')}
          </button>
        </div>
        <p className="text-sm text-neutral-300">{tx('Kéo chuột hoặc vuốt để nhìn quanh. Cuộn để thu phóng. Phím mũi tên cũng dùng được.')}</p>
      </div>

      {/* Choose this seat (hidden when reviewing a purchased ticket) */}
      {!fromTicket && <div className="absolute bottom-28 right-4 md:bottom-8 md:right-8">
        {!onSale ? (
          <p className={`${panel} px-4 py-3 text-sm text-neutral-300`}>{tx('Sự kiện chưa mở bán vé')}</p>
        ) : sold ? (
          <p className={`${panel} px-4 py-3 text-sm text-neutral-300`}>{tx('Ghế này đã có người')}</p>
        ) : (
          <Link to={buyTo} className="flex h-14 items-center rounded-xl bg-brand px-7 text-base font-bold text-white hover:brightness-110 focus-visible:outline-2 focus-visible:outline-white">
            {seat.kind === 'standing' ? tx('Mua vé khu này') : tx('Chọn ghế này')}
          </Link>
        )}
      </div>}
    </div>
  );
}
