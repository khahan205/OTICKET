import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDateTime } from '../format.js';
import { DIFFICULTY, queueSize } from '../lib/rush.js';
import Icon from './Icon.jsx';
import { btnPrimary } from './ui.js';
import { locale, tx } from '../i18n.jsx';

const LOBBY_SECONDS = 5;
const READY_SECONDS = 10;

const TIPS = [
  'Đừng tải lại trang hay mở thêm tab, bạn sẽ mất vị trí trong hàng chờ.',
  'Khi đến lượt, thời gian chọn ghế có giới hạn, hãy quyết định thật nhanh.',
  'Chọn sẵn hạng vé muốn mua để không mất thời gian khi vào trang chọn ghế.',
  'Ghế gần sân khấu thường hết đầu tiên, hãy chuẩn bị phương án dự phòng.',
  'Mỗi đơn hàng có giới hạn số vé, mua cho nhóm bạn hãy chia nhau đặt.',
];

const nf = { format: (n) => new Intl.NumberFormat(locale()).format(n) };

// Simulated virtual queue shown before the seat map: lobby countdown -> queue position -> "your turn".
export default function WaitingRoom({ event, venue, zones, onEnter, onSkip, difficulty = 'normal', practice = false }) {
  const cfg = DIFFICULTY[difficulty] || DIFFICULTY.normal;
  const total = useMemo(() => zones.reduce((a, z) => a + z.seats.length, 0), [zones]);
  const [phase, setPhase] = useState('lobby');
  const [lobby, setLobby] = useState(LOBBY_SECONDS);
  const [ahead, setAhead] = useState(0);
  const [behind, setBehind] = useState(0);
  const [ready, setReady] = useState(READY_SECONDS);
  const [tip, setTip] = useState(0);
  const start = useRef(null);

  // Lobby: gate opens after a short countdown
  useEffect(() => {
    if (phase !== 'lobby') return undefined;
    const t = setInterval(() => setLobby((s) => {
      if (s > 1) return s - 1;
      const size = queueSize(total, cfg.queue);
      const pos = Math.round(size * (0.55 + Math.random() * 0.35));
      start.current = { pos, at: Date.now(), dur: cfg.dur[0] + Math.random() * (cfg.dur[1] - cfg.dur[0]) };
      setAhead(pos);
      setBehind(size - pos);
      setPhase('queue');
      return 0;
    }), 1000);
    return () => clearInterval(t);
  }, [phase, total, cfg]);

  // Queue: position drains along an eased curve with random stalls, while newcomers pile up behind
  useEffect(() => {
    if (phase !== 'queue') return undefined;
    const t = setInterval(() => {
      const { pos, at, dur } = start.current;
      const p = Math.min(1, (Date.now() - at) / dur);
      if (Math.random() < 0.18 && p < 0.95) return; // stall: the line occasionally stops moving
      const next = Math.round(pos * (1 - p) ** 1.25);
      setAhead((a) => Math.min(a, next));
      setBehind((b) => b + Math.floor(Math.random() * 40));
      if (p >= 1) setPhase('ready');
    }, 300);
    return () => clearInterval(t);
  }, [phase]);

  useEffect(() => {
    if (phase !== 'queue') return undefined;
    const t = setInterval(() => setTip((i) => (i + 1) % TIPS.length), 4500);
    return () => clearInterval(t);
  }, [phase]);

  // Your turn: enter automatically if the buyer does not click
  useEffect(() => {
    if (phase !== 'ready') return undefined;
    const t = setInterval(() => setReady((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => { if (phase === 'ready' && ready === 0) onEnter(); }, [phase, ready, onEnter]);

  // Live stock per tier (zones already include seats taken by simulated rivals)
  const stock = useMemo(() => {
    const m = new Map();
    for (const z of zones) {
      const k = z.tier_name || z.zone_name;
      const e = m.get(k) || { name: k, color: z.color, price: z.price || 0, free: 0, all: 0 };
      e.all += z.seats.length;
      e.free += z.seats.filter((s) => s[4] !== 1).length;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.price - a.price);
  }, [zones]);

  const initial = start.current?.pos || 1;
  const progress = phase === 'lobby' ? 0 : phase === 'ready' ? 100 : Math.round((1 - ahead / initial) * 100);
  const waitMin = Math.max(1, Math.ceil(ahead / 450));

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <div className="overflow-hidden rounded-3xl bg-[#1c1c1f] text-white shadow-xl">
        <div className="relative px-6 pb-6 pt-7 sm:px-8"
          style={{ background: `radial-gradient(120% 90% at 50% 0%, ${event.accent_color || '#E20A21'}55, transparent 70%)` }}>
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-brand-soft">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-soft opacity-75 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-brand-soft" />
            </span>
            {tx('Phòng chờ mua vé')}
            {practice && <span className="rounded-md bg-white/15 px-2 py-0.5 text-[0.65rem] tracking-widest text-white">{tx('Luyện tập ·')} {cfg.label}</span>}
          </p>
          <h1 className="mt-3 text-2xl font-bold leading-tight sm:text-3xl">{event.title}</h1>
          <p className="mt-1 text-sm text-neutral-300">{venue.name} · {formatDateTime(event.starts_at)}</p>
        </div>

        <div className="border-t border-white/10 px-6 py-7 text-center sm:px-8" aria-live="polite">
          {phase === 'lobby' && (
            <>
              <p className="text-sm text-neutral-300">{tx('Cổng vào mở sau')}</p>
              <p className="mt-1 font-mono text-6xl font-bold tabular-nums">00:0{lobby}</p>
              <p className="mt-3 text-sm text-neutral-300">{tx('Bạn đã vào phòng chờ. Vị trí xếp hàng sẽ được chia ngẫu nhiên khi cổng mở.')}</p>
            </>
          )}
          {phase === 'queue' && (
            <>
              <p className="text-sm text-neutral-300">{tx('Số người đứng trước bạn')}</p>
              <p className="mt-1 font-mono text-6xl font-bold tabular-nums">{nf.format(ahead)}</p>
              <p className="mt-3 text-sm text-neutral-300">
                {tx('Thời gian chờ ước tính: khoảng')} {waitMin} {tx('phút ·')} {nf.format(behind)} {tx('người đang xếp hàng sau bạn')}
              </p>
            </>
          )}
          {phase === 'ready' && (
            <>
              <p className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[#28282a] text-white dark:bg-white dark:text-black"><Icon name="check" className="h-9 w-9" /></p>
              <p className="mt-4 text-3xl font-bold">{tx('Đến lượt bạn!')}</p>
              <p className="mt-2 text-sm text-neutral-300">{tx('Bạn có')} {Math.round(cfg.select / 60)} {tx('phút để chọn ghế. Tự động vào sau')} {ready} {tx('giây.')}</p>
              <button type="button" onClick={onEnter} className={`${btnPrimary} mx-auto mt-5`}>{tx('Vào chọn ghế ngay')}</button>
            </>
          )}

          <div className="mt-6 h-2.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label={tx('Tiến độ hàng chờ')}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
            <div className="h-full rounded-full bg-gradient-to-r from-brand to-brand-soft transition-[width] duration-300" style={{ width: `${progress}%` }} />
          </div>
          {phase === 'queue' && <p className="mt-4 text-sm text-neutral-200">{tx(TIPS[tip])}</p>}
        </div>
      </div>

      <section aria-labelledby="stock-h" className="rounded-[1.75rem] border border-black/10 bg-white dark:border-white/10 dark:bg-[#1c1c1f] p-5">
        <h2 id="stock-h" className="flex items-center gap-2 text-base font-bold">
          <Icon name="fire" className="h-5 w-5 text-[#E53935]" /> {tx('Tình trạng vé trực tiếp')}
        </h2>
        <p className="text-sm text-muted dark:text-muted-night">{tx('Những người đứng trước bạn đang mua vé.')}</p>
        <ul className="mt-4 flex flex-col gap-3">
          {stock.map((t) => {
            const pct = t.all ? Math.round((t.free / t.all) * 100) : 0;
            return (
              <li key={t.name}>
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 font-semibold">
                    <span className="h-3 w-3 rounded-full" style={{ background: t.color }} aria-hidden="true" />{t.name}
                  </span>
                  <span className={pct <= 15 ? 'font-bold text-[#E53935]' : 'text-muted dark:text-muted-night'}>
                    {pct === 0 ? tx('Hết vé') : tx('Còn {pct}%', { pct })}
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/5">
                  <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, background: t.color }} />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {onSkip && <button type="button" onClick={onSkip} className="self-center text-sm text-muted underline focus-visible:outline-2 focus-visible:outline-brand dark:text-muted-night">
        {tx('Bỏ qua hàng chờ (chế độ dùng thử)')}
      </button>}
    </div>
  );
}
