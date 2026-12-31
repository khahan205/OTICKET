import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, put } from '../api.js';
import { useAuth } from '../auth.jsx';
import Icon from '../components/Icon.jsx';
import Venue3D from '../components/Venue3D.jsx';
import { centerSeat, flattenZones } from '../lib/viewRig.js';
import { STICK_COLORS, defaultStickColor } from '../lib/venueScene.js';
import { DEFAULT_BPM, DEFAULT_LENGTH, PART_NAMES, formatClock, showAt, youtubeId } from '../lib/concertShow.js';
import { tx } from '../i18n.jsx';

const panel = 'rounded-2xl border border-white/15 bg-black/60 backdrop-blur';
const btn = 'flex h-11 items-center justify-center gap-2 rounded-full border border-white/25 px-4 text-sm font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40';
const bigBtn = 'glow-hover mt-7 flex h-14 items-center gap-2 rounded-full bg-white px-8 text-base font-bold text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white';
const PART_STARTS = [0, 0.06, 0.25, 0.32, 0.55, 0.68, 0.92];
const PRE_SHOW = { idle: true, level: 0.22, speed: 0.3, beat: 0, lasers: false, sparks: false, fireworks: false, strobe: false, tint: null };
const POLL_MS = 2000;
const SEEK_GAP_MS = 5000; // give the player time to buffer before correcting it again
const START_GAP_MS = 20000;
const DRIFT = 1.5; // seconds the music may be off before it is pulled back to the show clock

// Load the official YouTube IFrame Player API once
let ytReady;
function loadYouTube() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  ytReady ||= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { ytReady = null; reject(new Error('youtube')); };
    document.head.appendChild(s);
  });
  return ytReady;
}

// Live 3D concert. The admin runs the show (song, start, pause, seek); every viewer follows the same
// server clock, so lights, lasers, fireworks and the music are in step for everyone watching.
export default function Concert3D() {
  const { key } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [cam, setCam] = useState('orbit');
  const [effects, setEffects] = useState({ sticks: true, stickColor: STICK_COLORS[0].hex, show: true });
  const [live, setLive] = useState(null); // show state from the server
  const [joined, setJoined] = useState(false); // the viewer clicked in (browsers only play sound after a click)
  const [link, setLink] = useState('');
  const [bpmInput, setBpmInput] = useState(String(DEFAULT_BPM));
  const [songError, setSongError] = useState('');
  const [adminError, setAdminError] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false); // the YouTube player can be controlled
  const [, setTick] = useState(0); // re-render a few times per second for the clock

  const liveRef = useRef(null);
  const offset = useRef(0); // server clock minus this device's clock (ms)
  const playerRef = useRef(null);
  const playerBox = useRef(null);
  const lastSeek = useRef({ at: 0, key: '' });

  useEffect(() => {
    api(`/events/${key}/seats`).then((d) => {
      setData(d);
      setEffects((e) => ({ ...e, stickColor: defaultStickColor(d.venue) }));
    }).catch((e) => setError(e.message));
  }, [key]);
  const eventId = data?.event.id;

  const apply = (s, sentAt) => {
    // half the round trip is the usual delay of the answer
    if (sentAt) offset.current = s.now - (sentAt + Date.now()) / 2;
    liveRef.current = s;
    setLive(s);
  };

  // Viewers (and the admin) follow the show state on the server
  useEffect(() => {
    if (!eventId) return undefined;
    let stop = false;
    const pull = () => {
      const sentAt = Date.now();
      api(`/events/${eventId}/show`).then((s) => { if (!stop) apply(s, sentAt); }).catch(() => {});
    };
    pull();
    const id = setInterval(() => { if (!document.hidden) pull(); }, POLL_MS);
    return () => { stop = true; clearInterval(id); };
  }, [eventId]);

  // Fill the admin form with the current song once
  const filled = useRef(false);
  useEffect(() => {
    if (!live || filled.current) return;
    filled.current = true;
    if (live.video) setLink(`https://youtu.be/${live.video}`);
    setBpmInput(String(live.bpm || DEFAULT_BPM));
  }, [live]);

  // Where the show is right now, by the server clock
  const clockOf = (s) => {
    if (!s) return { time: 0, duration: DEFAULT_LENGTH, phase: 'idle' };
    const duration = s.duration > 20 ? s.duration : DEFAULT_LENGTH;
    const time = s.status === 'playing' ? s.position + (Date.now() + offset.current - s.at) / 1000 : s.position;
    if (s.status === 'playing' && time >= duration) return { time: duration, duration, phase: 'ended' };
    return { time: Math.max(0, time), duration, phase: s.status };
  };

  // Called by the 3D view every frame
  const showRef = useRef(null);
  showRef.current = () => {
    const s = liveRef.current;
    const c = clockOf(s);
    const video = s?.video || null; // the LED screens show the song cover
    if (c.phase === 'idle') return { ...PRE_SHOW, video, part: tx('Chờ mở màn') };
    if (c.phase === 'ended') return { ...PRE_SHOW, video, part: tx('Cảm ơn bạn!') };
    const at = showAt(c.time, c.duration, s.bpm || DEFAULT_BPM);
    const st = { ...at.state, video, part: tx(PART_NAMES[at.index]) };
    return c.phase === 'paused' ? { ...st, beat: 0, speed: st.speed * 0.3, strobe: false } : st;
  };

  // The YouTube player (kept visible in the corner, as YouTube requires); our buttons control it
  const videoId = live?.video || null;
  useEffect(() => {
    if (!videoId || !joined || !playerBox.current) return undefined;
    let dead = false;
    setSongError('');
    setReady(false);
    lastSeek.current = { at: 0, key: '' };
    loadYouTube().then((YT) => {
      if (dead) return;
      const host = document.createElement('div');
      playerBox.current.replaceChildren(host);
      playerRef.current = new YT.Player(host, {
        videoId,
        width: 200,
        height: 200,
        playerVars: { playsinline: 1, rel: 0, controls: 0, disablekb: 1, modestbranding: 1 },
        events: {
          onReady: () => { if (!dead) setReady(true); },
          onError: (e) => {
            setSongError(e.data === 101 || e.data === 150
              ? tx('Chủ video không cho phép phát nhúng trên trang khác. Hãy thử bài khác.')
              : tx('Không phát được video này. Hãy kiểm tra lại đường link.'));
          },
        },
      });
    }).catch(() => { if (!dead) setSongError(tx('Không tải được trình phát YouTube. Show vẫn chạy với nhịp có sẵn.')); });
    return () => {
      dead = true;
      try { playerRef.current?.destroy?.(); } catch { /* the player may already be gone */ }
      playerRef.current = null;
      setReady(false);
    };
  }, [videoId, joined, Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the music on the show clock; refresh the time line
  const sentDuration = useRef(null);
  useEffect(() => {
    const id = setInterval(() => {
      setTick((n) => n + 1);
      const p = playerRef.current;
      if (!ready || !p?.getPlayerState) return;
      const c = clockOf(liveRef.current);
      const YT = window.YT.PlayerState;
      const state = p.getPlayerState();
      const cur = p.getCurrentTime() || 0;
      if (c.phase === 'playing') {
        const action = `${liveRef.current.at}`;
        const since = Date.now() - lastSeek.current.at;
        const did = () => { lastSeek.current = { at: Date.now(), key: action }; };
        if (state === YT.PLAYING || state === YT.PAUSED) {
          // Pull the music back when it drifts, leaving time to buffer; follow a new admin action right away
          if (Math.abs(cur - c.time) > DRIFT && (lastSeek.current.key !== action || since > SEEK_GAP_MS)) { p.seekTo(c.time, true); did(); }
          if (state === YT.PAUSED) p.playVideo();
        } else if (state !== YT.BUFFERING && (!lastSeek.current.at || since > START_GAP_MS)) {
          // Not started yet: YouTube only starts reliably from the beginning, the jump to the right spot follows
          // once it plays. Asking again too soon would restart the loading (or an ad), so wait in between.
          p.playVideo();
          lastSeek.current = { at: Date.now(), key: '' };
        }
      } else {
        if (state === YT.PLAYING || state === YT.BUFFERING) p.pauseVideo();
        if (state === YT.PAUSED && c.phase === 'paused' && Math.abs(cur - c.time) > 1) p.seekTo(c.time, true);
      }
      // The admin's player tells the server how long the song is, so everyone stretches the show the same way
      const d = Math.round(p.getDuration?.() || 0);
      if (isAdmin && d > 0 && liveRef.current && liveRef.current.duration !== d && sentDuration.current !== d) {
        sentDuration.current = d;
        put(`/events/${eventId}/show`, { action: 'duration', duration: d }).then((s) => apply(s)).catch(() => {});
      }
    }, 400);
    return () => clearInterval(id);
  }, [ready, isAdmin, eventId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Admin actions
  const send = async (body) => {
    setBusy(true);
    setAdminError('');
    const sentAt = Date.now();
    try { apply(await put(`/events/${eventId}/show`, body), sentAt); } catch (e) { setAdminError(e.message); } finally { setBusy(false); }
  };
  const clock = clockOf(live);
  const play = () => { setJoined(true); send({ action: 'play', ...(clock.phase === 'ended' ? { position: 0 } : {}) }); };
  const pause = () => send({ action: 'pause' });
  const seek = (time) => send({ action: 'seek', position: time });
  const saveSong = (e) => {
    e.preventDefault();
    const id = youtubeId(link);
    if (link.trim() && !id) { setSongError(tx('Đường link YouTube chưa đúng. Ví dụ: https://www.youtube.com/watch?v=...')); return; }
    setSongError('');
    sentDuration.current = null;
    send({ action: 'song', video: id || '', bpm: Number(bpmInput) || DEFAULT_BPM });
  };

  const backPath = data ? `/su-kien/${data.event.slug}` : '/';
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') navigate(backPath);
      else if (isAdmin && joined && e.key === ' ' && e.target === document.body) { e.preventDefault(); (clockOf(liveRef.current).phase === 'playing' ? pause : play)(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const seats = useMemo(() => (data ? flattenZones(data.zones) : []), [data]);
  const zoneCode = params.get('khu') || data?.zones[0]?.zone_code;
  const seat = useMemo(() => (seats.length ? centerSeat(seats, zoneCode) || seats[0] : null), [seats, zoneCode]);

  const shell = 'site fixed inset-0 z-50 overflow-hidden bg-black text-white';
  if (error) return <div className={`${shell} flex items-center justify-center p-8`}><p role="alert" className="text-lg">{error}. <Link to="/" className="underline">{tx('Về trang chủ')}</Link></p></div>;
  if (!data || !seat) return <div className={`${shell} flex items-center justify-center`}><p>{tx('Đang tải cảnh 3D…')}</p></div>;

  const { phase, time, duration } = clock;
  let part = 0;
  for (let i = 0; i < PART_STARTS.length; i += 1) if (time / duration >= PART_STARTS[i]) part = i;
  const progress = Math.min(1, time / duration);
  const partName = phase === 'idle' ? tx('Chờ mở màn') : phase === 'ended' ? tx('Show đã kết thúc')
    : phase === 'paused' ? `${tx(PART_NAMES[part])} · ${tx('Tạm dừng')}` : tx(PART_NAMES[part]);
  const overlay = !joined || phase === 'idle' || phase === 'ended';

  return (
    <div className={shell}>
      <Venue3D venue={data.venue} event={data.event} zones={data.zones} seats={seats} seat={seat} crowd="full" effects={effects}
        show={showRef} camera={cam} wheelZoom={cam === 'seat'}
        label={tx('Concert 3D {title}. Ánh sáng, laser và pháo hoa chạy theo kịch bản của show.', { title: data.event.title })} />

      {/* Top left: event + current part */}
      <div className={`${panel} absolute left-4 top-4 flex max-w-[calc(100%-7rem)] items-center gap-3 p-2.5 pr-5 md:left-8 md:top-6`}>
        <Link to={backPath} aria-label={tx('Quay lại trang sự kiện')} className={`${btn} w-11 shrink-0 px-0`}><Icon name="left" /></Link>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-white/55">
            {tx('Concert 3D')}
            {phase === 'playing' && <span className="rounded-full bg-brand px-2 py-0.5 text-[0.625rem] font-bold tracking-[0.12em] text-white">LIVE</span>}
          </p>
          <h1 className="truncate text-lg font-bold">{data.event.title}</h1>
          <p className="truncate text-sm text-white/70" aria-live="polite">{partName}</p>
        </div>
      </div>
      <Link to={backPath} className={`${btn} ${panel} absolute right-4 top-4 md:right-8 md:top-6`}>{tx('Thoát')}</Link>

      {/* Join / waiting / ending screens */}
      {overlay && (
        <div className="absolute inset-0 flex items-end justify-center bg-black/45 p-6 pb-16 md:items-center md:pb-6">
          <div className="flex max-w-xl flex-col items-center text-center">
            {!joined ? (
              <>
                <p className="font-dot text-6xl leading-none md:text-7xl">{phase === 'playing' || phase === 'paused' ? tx('Show đang diễn') : tx('Sẵn sàng?')}</p>
                <p className="mt-4 text-base text-white/75 md:text-lg">
                  {isAdmin ? tx('Bạn là quản trị viên: bạn chọn nhạc và điều khiển show cho mọi người cùng xem.')
                    : phase === 'idle' ? tx('Show sẽ bắt đầu khi ban tổ chức bấm mở màn. Vào trước để giữ chỗ nhé.')
                      : tx('Mọi người đang cùng xem. Vào để xem tiếp từ đúng đoạn đang diễn.')}
                </p>
                <button type="button" onClick={() => setJoined(true)} className={bigBtn}>
                  <Icon name="play" className="h-5 w-5" /> {isAdmin ? tx('Vào phòng điều khiển') : tx('Vào xem')}
                </button>
              </>
            ) : phase === 'idle' ? (
              <>
                <p className="font-dot text-6xl leading-none md:text-7xl">{isAdmin ? tx('Sẵn sàng?') : tx('Chờ mở màn')}</p>
                <p className="mt-4 text-base text-white/75 md:text-lg">
                  {isAdmin ? (videoId ? tx('Mọi người đang xem sẽ thấy show bắt đầu cùng lúc với bạn.') : tx('Chưa có nhạc: dán link YouTube ở góc dưới, hoặc chạy show với nhịp có sẵn.'))
                    : tx('Show sẽ bắt đầu khi ban tổ chức bấm mở màn.')}
                </p>
                {isAdmin && <button type="button" onClick={play} disabled={busy} className={bigBtn}><Icon name="play" className="h-5 w-5" /> {tx('Bắt đầu show')}</button>}
              </>
            ) : (
              <>
                <p className="font-dot text-6xl leading-none md:text-7xl">{tx('Cảm ơn bạn!')}</p>
                <div className="mt-7 flex flex-wrap justify-center gap-3">
                  {isAdmin && <button type="button" onClick={play} disabled={busy} className="flex h-14 items-center rounded-full bg-white px-8 text-base font-bold text-black">{tx('Diễn lại')}</button>}
                  <Link to={backPath} className="flex h-14 items-center rounded-full border border-white/30 px-8 text-base font-semibold hover:bg-white/10">{tx('Mua vé concert')}</Link>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Bottom: time line + controls (on phones the overlay takes this place) */}
      <div className={`absolute bottom-4 left-4 right-4 flex-col gap-3 md:bottom-6 md:left-8 md:flex ${isAdmin || videoId ? 'md:right-[16.5rem]' : 'md:right-8'} ${overlay ? 'hidden' : 'flex'}`}>
        <div className={`${panel} p-3`}>
          {isAdmin ? (
            <div className="relative h-8">
              <input type="range" min="0" max={Math.round(duration)} step="1" value={Math.round(time)} disabled={busy}
                onChange={(e) => seek(Number(e.target.value))} aria-label={tx('Tua show')}
                className="absolute inset-0 h-8 w-full cursor-pointer accent-white" />
            </div>
          ) : (
            <div className="my-3 h-1.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-label={tx('Tiến độ show')}
              aria-valuemin={0} aria-valuemax={Math.round(duration)} aria-valuenow={Math.round(time)}>
              <div className="h-full rounded-full bg-white" style={{ width: `${progress * 100}%` }} />
            </div>
          )}
          <div className="mt-1 hidden flex-wrap gap-x-3 gap-y-1 text-[0.75rem] text-white/55 md:flex" aria-hidden="true">
            {PART_NAMES.map((n, i) => (isAdmin ? (
              <button key={n} type="button" tabIndex={-1} onClick={() => seek(PART_STARTS[i] * duration + 0.5)}
                className={`hover:text-white ${phase !== 'idle' && part === i ? 'text-white' : ''}`}>{tx(n)}</button>
            ) : (
              <span key={n} className={phase !== 'idle' && part === i ? 'text-white' : ''}>{tx(n)}</span>
            )))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {isAdmin && (phase === 'playing'
              ? <button type="button" onClick={pause} disabled={busy} className={btn}><Icon name="pause" className="h-4 w-4" />{tx('Tạm dừng')}</button>
              : <button type="button" onClick={play} disabled={busy} className={btn}><Icon name="play" className="h-4 w-4" />{tx('Phát')}</button>)}
            {isAdmin && <button type="button" onClick={() => send({ action: 'stop' })} disabled={busy} className={btn}>{tx('Về đầu')}</button>}
            <span className="min-w-[5.5rem] text-sm tabular-nums text-white/75">{formatClock(time)} / {formatClock(duration)}</span>
            <span className="mx-1 hidden h-7 w-px bg-white/20 md:block" aria-hidden="true" />
            <button type="button" aria-pressed={cam === 'orbit'} onClick={() => setCam('orbit')} className={`${btn} ${cam === 'orbit' ? '!border-white !bg-white !text-black' : ''}`}>{tx('Máy quay bay')}</button>
            <button type="button" aria-pressed={cam === 'seat'} onClick={() => setCam('seat')} className={`${btn} ${cam === 'seat' ? '!border-white !bg-white !text-black' : ''}`}>{tx('Xem từ khán đài')}</button>
            {cam === 'seat' && (
              <select value={seat.zone_code} onChange={(e) => setParams({ khu: e.target.value }, { replace: true })} aria-label={tx('Chọn khu')}
                className="h-11 rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold">
                {data.zones.map((z) => <option key={z.zone_code} value={z.zone_code}>{z.zone_name}</option>)}
              </select>
            )}
            <div role="group" aria-label={tx('Lightstick của khán giả')} className="flex items-center gap-1.5">
              {STICK_COLORS.map((c) => {
                const on = effects.stickColor === c.hex;
                return (
                  <button key={c.hex} type="button" aria-pressed={on} aria-label={tx('Lightstick màu {name}', { name: c.name })} title={c.name}
                    onClick={() => setEffects((e) => ({ ...e, sticks: true, stickColor: c.hex }))}
                    className={`h-7 w-7 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-white ${on ? 'border-white' : 'border-white/20'}`}
                    style={{ background: c.hex, boxShadow: on ? `0 0 12px ${c.hex}` : 'none' }} />
                );
              })}
            </div>
          </div>
          {adminError && <p role="alert" className="mt-2 text-sm text-brand">{adminError}</p>}
        </div>
      </div>

      {/* Right: the song. The admin picks it; the YouTube player stays visible, as YouTube's terms require */}
      {(isAdmin || (videoId && joined)) && (
        <div className={`${panel} absolute right-4 top-[6.75rem] w-[13.5rem] p-2.5 md:bottom-6 md:right-8 md:top-auto`}>
          {isAdmin ? (
            <form onSubmit={saveSong} className="flex flex-col gap-2">
              <label htmlFor="song" className="text-xs font-semibold text-white/70">{tx('Nhạc từ YouTube')}</label>
              <input id="song" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://youtu.be/..."
                className="h-9 min-w-0 rounded-full border border-white/20 bg-white/10 px-3 text-xs outline-none focus:border-white/60" />
              <div className="flex gap-1.5">
                <label className="flex h-9 min-w-0 flex-1 items-center gap-1.5 rounded-full border border-white/20 px-3 text-xs">
                  <span className="font-semibold">BPM</span>
                  <input type="number" min="60" max="200" value={bpmInput} onChange={(e) => setBpmInput(e.target.value)}
                    className="w-full min-w-0 bg-transparent tabular-nums outline-none" aria-label={tx('Nhịp bài hát (BPM)')} />
                </label>
                <button type="submit" disabled={busy} className="h-9 shrink-0 rounded-full bg-white px-3 text-xs font-bold text-black">{tx('Lưu')}</button>
              </div>
            </form>
          ) : (
            <p className="text-xs font-semibold text-white/70">{tx('Nhạc của show')}</p>
          )}
          {songError && <p role="alert" className="mt-2 text-xs text-brand">{songError}</p>}
          <div ref={playerBox} className={`mt-2 h-[200px] w-[200px] overflow-hidden rounded-xl bg-black ${videoId && joined ? '' : 'hidden'}`} />
          {isAdmin && !videoId && <p className="mt-2 text-xs leading-snug text-white/55">{tx('Chưa có nhạc: show chạy với nhịp có sẵn trong {time}.', { time: formatClock(DEFAULT_LENGTH) })}</p>}
          {isAdmin && <p className="mt-2 text-[0.6875rem] leading-snug text-white/45">{tx('Lưu nhạc mới sẽ đưa show về đầu cho mọi người.')}</p>}
        </div>
      )}
    </div>
  );
}
