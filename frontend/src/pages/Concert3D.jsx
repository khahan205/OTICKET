import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';
import Venue3D from '../components/Venue3D.jsx';
import { centerSeat, flattenZones } from '../lib/viewRig.js';
import { STICK_COLORS, defaultStickColor } from '../lib/venueScene.js';
import { DEFAULT_BPM, DEFAULT_LENGTH, PART_NAMES, formatClock, showAt, youtubeId } from '../lib/concertShow.js';
import { tx } from '../i18n.jsx';

// No backdrop blur here: blurring a moving 3D scene on every frame is very slow on weak graphics cards
const panel = 'rounded-2xl border border-white/15 bg-black/70';
const btn = 'flex h-11 items-center justify-center gap-2 rounded-full border border-white/25 px-4 text-sm font-semibold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-40';
const PART_STARTS = [0, 0.06, 0.25, 0.32, 0.55, 0.68, 0.92];
// A box shaped like a stage screen, `width` px wide, with its player filling it (the overflow is cut off)
function shapeBox(el, { w, h }, width) {
  const height = Math.round((width * h) / w);
  Object.assign(el.style, { left: 0, top: 0, width: `${width}px`, height: `${height}px`, borderRadius: 0 });
  const f = el.firstElementChild;
  if (!f) return;
  const fw = Math.max(width, height * (16 / 9)), fh = fw * (9 / 16);
  Object.assign(f.style, { position: 'absolute', maxWidth: 'none', width: `${fw}px`, height: `${fh}px`, left: `${(width - fw) / 2}px`, top: `${(height - fh) / 2}px` });
}
const PRE_SHOW = { idle: true, level: 0.22, speed: 0.3, beat: 0, lasers: false, sparks: false, flames: null, step: 0, fireworks: 0, strobe: false, tint: null };
const songKey = (slug) => `oticket.concert.song.${slug}`;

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

// Scripted 3D concert: lights, lasers, flames and fireworks follow a show timeline stretched over the song.
const LEAD = 6; // seconds a copy of the video loads ahead before it joins the main one
export default function Concert3D() {
  const { key } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [cam, setCam] = useState('orbit');
  const [effects, setEffects] = useState({ sticks: true, stickColor: STICK_COLORS[0].hex, show: true });
  const [bpm, setBpm] = useState(DEFAULT_BPM);
  const [link, setLink] = useState('');
  const [videoId, setVideoId] = useState(null);
  const [songError, setSongError] = useState('');
  const [ready, setReady] = useState(false); // the YouTube player can be controlled
  const [phase, setPhase] = useState('idle'); // idle | playing | paused | ended
  const [ui, setUi] = useState({ time: 0, duration: DEFAULT_LENGTH, part: 0 });

  const playerRef = useRef(null);
  const playerBox = useRef(null); // holds the player: in the corner, or behind the clear window of the stage screen
  const cornerSlot = useRef(null);
  const boxes = useRef([]); // one element per stage screen: [0] is playerBox, the others hold silent copies of the video
  const [screens, setScreens] = useState([]); // sizes of the stage screens, from the 3D scene
  const [allLeds, setAllLeds] = useState(true);
  const [rolling, setRolling] = useState(false); // the main video has started once
  const [onLed, setOnLed] = useState(true);
  const rootRef = useRef(null);
  const [bare, setBare] = useState(false); // controls hidden, only the concert is visible
  const [full, setFull] = useState(false); // browser full screen
  const [awake, setAwake] = useState(true); // the pointer moved recently
  const clock = useRef({ base: 0, since: 0, running: false }); // used when no song is linked
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;

  useEffect(() => {
    api(`/events/${key}/seats`).then((d) => {
      setData(d);
      setEffects((e) => ({ ...e, stickColor: defaultStickColor(d.venue) }));
      const saved = localStorage.getItem(songKey(d.event.slug)) || '';
      setLink(saved);
      setVideoId(youtubeId(saved));
    }).catch((e) => setError(e.message));
  }, [key]);

  const seats = useMemo(() => (data ? flattenZones(data.zones) : []), [data]);
  const zoneCode = params.get('khu') || data?.zones[0]?.zone_code;
  const seat = useMemo(() => (seats.length ? centerSeat(seats, zoneCode) || seats[0] : null), [seats, zoneCode]);

  // Current position in the show: the YouTube player's clock when a song plays, otherwise our own.
  // The player reports its time only a few times per second, so fill in between to keep the beat smooth.
  const pendingPlay = useRef(false); // "start" was pressed before the player was ready
  const heard = useRef({ raw: -1, at: 0 });
  const withSong = Boolean(videoId && !songError);
  const now = useCallback(() => {
    if (withSong) {
      const p = playerRef.current;
      if (!ready || !p?.getCurrentTime) return { time: 0, duration: DEFAULT_LENGTH };
      const raw = p.getCurrentTime() || 0;
      if (raw !== heard.current.raw) heard.current = { raw, at: performance.now() };
      const extra = p.getPlayerState() === 1 ? Math.min(0.5, (performance.now() - heard.current.at) / 1000) : 0;
      const d = p.getDuration?.() || 0;
      return { time: raw + extra, duration: d > 20 ? d : DEFAULT_LENGTH };
    }
    const c = clock.current;
    const time = c.base + (c.running ? (performance.now() - c.since) / 1000 : 0);
    return { time, duration: DEFAULT_LENGTH };
  }, [withSong, ready]);

  // Called by the 3D view every frame. The stage screens show the song cover and the name of the part.
  const showRef = useRef(null);
  showRef.current = () => {
    if (phaseRef.current === 'idle') return { ...PRE_SHOW, video: videoId, part: tx('Chờ mở màn') };
    if (phaseRef.current === 'ended') return { ...PRE_SHOW, video: videoId, part: tx('Cảm ơn bạn!') };
    const { time, duration } = now();
    const at = showAt(time, duration, bpmRef.current);
    const st = { ...at.state, video: videoId, part: tx(PART_NAMES[at.index]) };
    return phaseRef.current === 'paused' ? { ...st, beat: 0, speed: st.speed * 0.3, sparks: false, flames: null, fireworks: 0, strobe: false } : st;
  };

  const room = useRef(6); // how many copies the connection can carry, see the copies below
  const lastTime = useRef(0); // last good position of the main video

  // The song cannot play: carry on with the built-in beat
  const failSong = (message) => {
    pendingPlay.current = false;
    clock.current = { base: 0, since: performance.now(), running: phaseRef.current === 'playing' };
    setSongError(message);
    setBare(false); // the message is in the song panel
  };

  // Create the YouTube player (kept visible in the corner, as YouTube requires)
  useEffect(() => {
    if (!videoId || !playerBox.current) return undefined;
    let dead = false;
    let retriedAt = -Infinity;
    lastTime.current = 0;
    setSongError('');
    setReady(false);
    setRolling(false);
    loadYouTube().then((YT) => {
      if (dead) return;
      const host = document.createElement('div'); // replaced by the player's iframe
      playerBox.current.replaceChildren(host);
      playerRef.current = new YT.Player(host, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1 },
        events: {
          onReady: (e) => {
            if (dead) return;
            setReady(true);
            if (pendingPlay.current) { pendingPlay.current = false; e.target.playVideo(); }
          },
          onStateChange: (e) => {
            if (e.data === YT.PlayerState.PLAYING) { setPhase('playing'); setRolling(true); }
            else if (e.data === YT.PlayerState.PAUSED && phaseRef.current === 'playing') setPhase('paused');
            else if (e.data === YT.PlayerState.ENDED) setPhase('ended');
          },
          onError: (e) => {
            if (e.data !== 101 && e.data !== 150 && lastTime.current > 1 && performance.now() - retriedAt > 20000) { // broke off midway: pick it up again
              retriedAt = performance.now();
              room.current = Math.min(room.current, 2);
              dropCopies(0); // nothing may compete with the main video now
              e.target.loadVideoById({ videoId, startSeconds: lastTime.current });
              return;
            }
            failSong(e.data === 101 || e.data === 150
              ? tx('Chủ video không cho phép phát nhúng trên trang khác. Hãy thử bài khác.')
              : tx('Không phát được video này. Hãy kiểm tra lại đường link.'));
          },
        },
      });
    }).catch(() => { if (!dead) failSong(tx('Không tải được trình phát YouTube. Show vẫn chạy với nhịp có sẵn.')); });
    return () => {
      dead = true;
      try { playerRef.current?.destroy?.(); } catch { /* the player may already be gone */ }
      playerRef.current = null;
      setReady(false);
    };
  }, [videoId, Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps

  // Silent copies for the other stage screens. They start after the main video and keep in step with it: small gaps are
  // closed by playing slightly faster or slower. For large ones the copy loads a few seconds ahead of the main video, then
  // waits for it: seeking to the current moment would always be late by the loading time. Phones get two copies at most.
  const copies = !allLeds || !rolling || songError ? 0 : Math.min(screens.length - 1, window.innerWidth < 768 ? 2 : 6);
  const copyList = useRef([]);
  const dropCopies = useCallback((from) => {
    for (const m of copyList.current.splice(from)) {
      try { m.player.destroy(); } catch { /* already gone */ }
      m.el.dataset.on = '';
      m.el.style.visibility = 'hidden';
      m.el.replaceChildren();
    }
  }, []);
  useEffect(() => {
    const YT = window.YT;
    if (!videoId || copies < 1 || !YT?.Player) { dropCopies(0); return undefined; }
    // one after the other: loading them all at once freezes the picture
    let timer = 0;
    let lastAt = 0;
    room.current = copies;
    const addNext = () => {
      const i = copyList.current.length;
      timer = setTimeout(addNext, 500);
      if (i >= room.current) return;
      const last = copyList.current[i - 1];
      const mainBusy = playerRef.current?.getPlayerState?.() !== 1;
      if (mainBusy || (last && !last.synced && performance.now() - lastAt < 12000)) return;
      lastAt = performance.now();
      const el = boxes.current[i + 1];
      const host = document.createElement('div');
      el.replaceChildren(host);
      const m = { el, ready: false, rate: 1, seekAt: 0, playAt: performance.now(), since: 0, hold: false, synced: false, failed: false, retried: false };
      m.player = new YT.Player(host, {
        videoId, width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, mute: 1, start: Math.ceil((playerRef.current?.getCurrentTime?.() || 0) + LEAD) },
        events: {
          onReady: (e) => { e.target.mute(); m.ready = true; },
          onError: () => { m.failed = true; },
        },
      });
      shapeBox(el, screens[i + 1], i < 2 ? 360 : 240); // a small player also loads a lighter video
      copyList.current.push(m);
    };
    addNext();
    return () => { clearTimeout(timer); dropCopies(0); };
  }, [videoId, copies, screens, dropCopies]);
  useEffect(() => {
    if (copies < 1) return undefined;
    let stalledAt = 0;
    let smoothSince = 0;
    let comebacks = 4;
    const id = setInterval(() => {
      const main = playerRef.current;
      const state = main?.getPlayerState?.();
      // the main video carries the music: when it has to wait for data, give up one copy (back after 30 smooth seconds)
      if (state === 1) {
        lastTime.current = main.getCurrentTime();
        stalledAt = 0;
        smoothSince ||= performance.now();
        if (room.current < copies && comebacks > 0 && performance.now() - smoothSince > 30000) { room.current += 1; comebacks -= 1; smoothSince = 0; }
      } else if (state !== 3) { stalledAt = 0; smoothSince = 0; } else {
        smoothSince = 0;
        // after a jump on the time line some loading is normal
        if (!stalledAt) stalledAt = performance.now() + (Math.abs(main.getCurrentTime() - lastTime.current) > 2 ? 7000 : 0);
        if (performance.now() - stalledAt > 3000 && copyList.current.length) {
          room.current = copyList.current.length - 1;
          dropCopies(room.current);
          stalledAt = 0;
        }
      }
      const shown = phaseRef.current === 'playing' || phaseRef.current === 'paused';
      for (const m of copyList.current) {
        if (!m.ready) continue;
        const own = m.player.getPlayerState();
        const now = performance.now();
        const hide = () => { m.since = 0; m.el.dataset.on = ''; m.el.style.visibility = 'hidden'; };
        if (!shown) hide();
        if (state === 2 || !shown) { if (own === 1) m.player.pauseVideo(); continue; }
        if (m.failed) { // one more try, once the main video runs
          hide();
          if (state === 1 && !m.retried) {
            Object.assign(m, { failed: false, retried: true, hold: false, playAt: now });
            m.player.loadVideoById({ videoId, startSeconds: main.getCurrentTime() + LEAD });
          }
          continue;
        }
        if (state !== 1) continue;
        const gap = main.getCurrentTime() - m.player.getCurrentTime();
        if (m.hold) { // loaded and waiting for the main video
          if (own === 1) m.player.pauseVideo();
          if (gap > -0.7 || gap < -LEAD * 2) {
            m.hold = false;
            m.playAt = now;
            setTimeout(() => m.player.playVideo?.(), gap > -0.7 ? Math.max(0, -gap * 1000 - 100) : 0);
          }
          continue;
        }
        if (own !== 1) { // asking again too soon keeps a loading player from ever starting
          if (own !== 3 && now - m.playAt > 6000) { m.playAt = now; m.player.playVideo(); }
          continue;
        }
        if (gap < -1.5 && gap > -LEAD * 2) { hide(); m.hold = true; m.player.pauseVideo(); continue; }
        if (Math.abs(gap) > 1.5) {
          if (now - m.seekAt > 10000) { m.seekAt = now; hide(); m.player.seekTo(main.getCurrentTime() + LEAD, true); }
          continue;
        }
        m.synced = true;
        // the player shows its title for a few seconds after starting: keep the stage picture until it is gone
        m.since ||= now;
        if (now - m.since > 3500) m.el.dataset.on = '1';
        const rate = Math.abs(gap) < 0.2 ? 1 : gap > 0 ? 1.25 : 0.75;
        if (rate !== m.rate) { m.rate = rate; m.player.setPlaybackRate(rate); }
      }
    }, 500);
    return () => clearInterval(id);
  }, [videoId, copies, dropCopies]);

  // Refresh the time line a few times per second; end the show when the built-in clock runs out
  useEffect(() => {
    const id = setInterval(() => {
      const { time, duration } = now();
      let part = 0;
      for (let i = 0; i < PART_STARTS.length; i += 1) if (time / duration >= PART_STARTS[i]) part = i;
      setUi({ time, duration, part });
      if (!withSong && phaseRef.current === 'playing' && time >= duration) {
        clock.current = { base: duration, since: 0, running: false };
        setPhase('ended');
      }
    }, 250);
    return () => clearInterval(id);
  }, [now, withSong]);

  const play = () => {
    if (phase === 'ended') seek(0);
    if (withSong) { if (ready) playerRef.current.playVideo(); else pendingPlay.current = true; } else clock.current = { ...clock.current, since: performance.now(), running: true };
    setPhase('playing');
  };
  const pause = () => {
    if (withSong) { pendingPlay.current = false; if (ready) playerRef.current.pauseVideo(); } else { const { time } = now(); clock.current = { base: time, since: 0, running: false }; }
    setPhase('paused');
  };
  function seek(time) {
    if (withSong) { if (ready) playerRef.current.seekTo(time, true); } else clock.current = { base: time, since: performance.now(), running: clock.current.running };
  }
  const applySong = (e) => {
    e.preventDefault();
    const id = youtubeId(link);
    if (link.trim() && !id) { setSongError(tx('Đường link YouTube chưa đúng. Ví dụ: https://www.youtube.com/watch?v=...')); return; }
    localStorage.setItem(songKey(data.event.slug), id ? link.trim() : '');
    if (id === videoId && ready) { setSongError(''); return; } // same song: nothing to reload
    pendingPlay.current = false;
    clock.current = { base: 0, since: 0, running: false };
    setPhase('idle');
    setSongError('');
    setVideoId(id);
  };

  // Full screen also hides the controls; leaving it (button or Esc) brings them back
  const canFull = Boolean(document.fullscreenEnabled);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (canFull) rootRef.current?.requestFullscreen().catch(() => { /* refused by the browser */ });
  };
  useEffect(() => {
    const onChange = () => { const on = Boolean(document.fullscreenElement); setFull(on); setBare(on); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  // With the controls hidden, the last buttons and the mouse pointer fade out until the pointer moves again
  useEffect(() => {
    setAwake(true);
    if (!bare) return undefined;
    let id = setTimeout(() => setAwake(false), 2500);
    const wake = () => { setAwake(true); clearTimeout(id); id = setTimeout(() => setAwake(false), 2500); };
    const names = ['pointermove', 'pointerdown', 'keydown'];
    for (const n of names) window.addEventListener(n, wake);
    return () => { clearTimeout(id); for (const n of names) window.removeEventListener(n, wake); };
  }, [bare]);

  const backPath = data ? `/su-kien/${data.event.slug}` : '/';
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'range';
      if (e.key === 'Escape') { if (bare) setBare(false); else if (!document.fullscreenElement) navigate(backPath); }
      else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'h') setBare((v) => !v);
      else if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'f') toggleFull();
      else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); (phaseRef.current === 'playing' ? pause : play)(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // While the show runs the song plays on the stage screen; before and after it, or on request, in the corner.
  // Only the style changes: moving the element in the page would reload the video.
  const ledOn = (onLed || bare) && withSong && (phase === 'playing' || phase === 'paused');
  useLayoutEffect(() => {
    const el = playerBox.current;
    if (!el) return;
    el.dataset.on = ledOn ? '1' : '';
    if (ledOn) { if (screens[0]) shapeBox(el, screens[0], 640); return; }
    if (el.firstElementChild) Object.assign(el.firstElementChild.style, { position: 'static', width: '100%', height: '100%' });
    const r = cornerSlot.current?.getBoundingClientRect();
    if (!r?.width) { el.style.visibility = 'hidden'; return; }
    Object.assign(el.style, {
      left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: 10, borderRadius: '0.75rem', transform: 'none', visibility: 'visible',
    });
  });

  const shell = 'site fixed inset-0 z-50 overflow-hidden bg-black text-white';
  if (error) return <div className={`${shell} flex items-center justify-center p-8`}><p role="alert" className="text-lg">{error}. <Link to="/" className="underline">{tx('Về trang chủ')}</Link></p></div>;
  if (!data || !seat) return <div className={`${shell} flex items-center justify-center`}><p>{tx('Đang tải cảnh 3D…')}</p></div>;

  const progress = Math.min(1, ui.time / ui.duration);
  const partName = phase === 'idle' ? tx('Chờ mở màn') : phase === 'ended' ? tx('Show đã kết thúc') : tx(PART_NAMES[ui.part]);

  return (
    <div ref={rootRef} className={`${shell} ${bare && !awake ? 'cursor-none' : ''}`}>
      <div ref={(el) => { playerBox.current = el; boxes.current[0] = el; }} className="absolute origin-top-left overflow-hidden bg-black will-change-transform" style={{ visibility: 'hidden' }} />
      {screens.slice(1).map((_, i) => (
        <div key={i} ref={(el) => { boxes.current[i + 1] = el; }} aria-hidden="true" className="pointer-events-none absolute origin-top-left overflow-hidden bg-black will-change-transform" style={{ visibility: 'hidden' }} />
      ))}
      <Venue3D venue={data.venue} event={data.event} zones={data.zones} seats={seats} seat={seat} crowd="full" effects={effects}
        show={showRef} camera={cam} videoRef={boxes} onScreens={setScreens} wheelZoom={cam === 'seat'}
        label={tx('Concert 3D {title}. Ánh sáng, laser, phun lửa và pháo hoa chạy theo kịch bản của show.', { title: data.event.title })} />

      {/* Top left: event + current part */}
      <div className={`${panel} absolute left-4 top-4 max-w-[calc(100%-8.5rem)] items-center gap-3 p-2.5 pr-5 md:left-8 md:top-6 md:max-w-[calc(100%-34rem)] ${bare ? 'hidden' : 'flex'}`}>
        <Link to={backPath} aria-label={tx('Quay lại trang sự kiện')} className={`${btn} w-11 shrink-0 px-0`}><Icon name="left" /></Link>
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.18em] text-white/55">{tx('Concert 3D')}</p>
          <h1 className="truncate text-lg font-bold">{data.event.title}</h1>
          <p className="truncate text-sm text-white/70" aria-live="polite">{partName}</p>
        </div>
      </div>
      {/* Top right: full screen, hide / show the controls, exit (phones use the back arrow) */}
      <div className={`absolute right-4 top-4 z-20 flex gap-2 transition-opacity duration-500 has-[:focus-visible]:opacity-100 md:right-8 md:top-6 ${bare && !awake ? 'opacity-0' : ''}`}>
        {canFull && (
          <button type="button" onClick={toggleFull} title={`${full ? tx('Thu nhỏ') : tx('Toàn màn hình')} (F)`} aria-label={full ? tx('Thu nhỏ') : tx('Toàn màn hình')}
            className={`${btn} ${panel} w-11 !rounded-full !px-0 md:w-auto md:!px-4`}>
            <Icon name={full ? 'shrink' : 'expand'} className="h-5 w-5" /><span className="hidden md:inline">{full ? tx('Thu nhỏ') : tx('Toàn màn hình')}</span>
          </button>
        )}
        <button type="button" onClick={() => setBare((v) => !v)} title={`${bare ? tx('Hiện điều khiển') : tx('Ẩn điều khiển')} (H)`} aria-label={bare ? tx('Hiện điều khiển') : tx('Ẩn điều khiển')}
          className={`${btn} ${panel} w-11 !rounded-full !px-0 md:w-auto md:!px-4`}>
          <Icon name={bare ? 'eye' : 'eyeOff'} className="h-5 w-5" /><span className="hidden md:inline">{bare ? tx('Hiện điều khiển') : tx('Ẩn điều khiển')}</span>
        </button>
        {!bare && <Link to={backPath} className={`${btn} ${panel} !rounded-full max-md:hidden`}>{tx('Thoát')}</Link>}
      </div>

      {/* Start overlay */}
      {phase === 'idle' && (
        <div className="absolute inset-0 flex items-end justify-center bg-black/45 p-6 pb-16 md:items-center md:pb-6">
          <div className="flex max-w-xl flex-col items-center text-center">
            <p className="font-dot text-6xl leading-none md:text-7xl">{tx('Sẵn sàng?')}</p>
            <p className="mt-4 text-base text-white/75 md:text-lg">
              {videoId ? tx('Show sẽ chạy theo bài hát bạn đã chọn.') : tx('Dán link YouTube ở góc dưới để có nhạc, hoặc xem show với nhịp có sẵn.')}
            </p>
            <button type="button" onClick={play}
              className="glow-hover mt-7 flex h-14 items-center gap-2 rounded-full bg-white px-8 text-base font-bold text-black focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              <Icon name="play" className="h-5 w-5" /> {tx('Bắt đầu show')}
            </button>
          </div>
        </div>
      )}
      {phase === 'ended' && (
        <div className="absolute inset-0 flex items-end justify-center bg-black/45 p-6 pb-16 md:items-center md:pb-6">
          <div className="flex flex-col items-center text-center">
            <p className="font-dot text-6xl leading-none md:text-7xl">{tx('Cảm ơn bạn!')}</p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <button type="button" onClick={play} className="flex h-14 items-center rounded-full bg-white px-8 text-base font-bold text-black">{tx('Xem lại')}</button>
              <Link to={backPath} className="flex h-14 items-center rounded-full border border-white/30 px-8 text-base font-semibold hover:bg-white/10">{tx('Mua vé concert')}</Link>
            </div>
          </div>
        </div>
      )}

      {/* Bottom: time line + controls */}
      {/* on phones the start / end screen takes this place */}
      <div className={`absolute bottom-4 left-4 right-4 flex-col gap-3 md:bottom-6 md:left-8 md:right-[16.5rem] ${bare ? 'hidden' : phase === 'idle' || phase === 'ended' ? 'hidden md:flex' : 'flex'}`}>
        <div className={`${panel} p-3`}>
          <div className="relative h-8">
            <input type="range" min="0" max={Math.round(ui.duration)} step="1" value={Math.round(ui.time)}
              onChange={(e) => seek(Number(e.target.value))} aria-label={tx('Tua show')}
              className="absolute inset-0 h-8 w-full cursor-pointer accent-white" style={{ '--p': progress }} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {phase === 'playing'
              ? <button type="button" onClick={pause} className={btn}><Icon name="pause" className="h-4 w-4" />{tx('Tạm dừng')}</button>
              : <button type="button" onClick={play} className={btn}><Icon name="play" className="h-4 w-4" />{tx('Phát')}</button>}
            <span className="min-w-[5.5rem] text-sm tabular-nums text-white/75">{formatClock(ui.time)} / {formatClock(ui.duration)}</span>
            <span className="mx-1 hidden h-7 w-px bg-white/20 md:block" aria-hidden="true" />
            <button type="button" aria-pressed={cam === 'orbit'} onClick={() => setCam('orbit')} className={`${btn} ${cam === 'orbit' ? '!border-white !bg-white !text-black' : ''}`}>{tx('Máy quay bay')}</button>
            <button type="button" aria-pressed={cam === 'seat'} onClick={() => setCam('seat')} className={`${btn} ${cam === 'seat' ? '!border-white !bg-white !text-black' : ''}`}>{tx('Xem từ khán đài')}</button>
            {cam === 'seat' && (
              <select value={seat.zone_code} onChange={(e) => setParams({ khu: e.target.value }, { replace: true })} aria-label={tx('Chọn khu')}
                className="h-11 rounded-full border border-white/25 bg-black/60 px-4 text-sm font-semibold">
                {data.zones.map((z) => <option key={z.zone_code} value={z.zone_code}>{z.zone_name}</option>)}
              </select>
            )}
            <label className="flex h-11 items-center gap-2 rounded-full border border-white/25 px-4 text-sm">
              <span className="font-semibold">BPM</span>
              <input type="number" min="60" max="200" value={bpm} onChange={(e) => setBpm(Math.min(200, Math.max(60, Number(e.target.value) || DEFAULT_BPM)))}
                className="w-14 bg-transparent tabular-nums outline-none" aria-label={tx('Nhịp bài hát (BPM)')} />
            </label>
            <div role="group" aria-label={tx('Lightstick của khán giả')} className="flex flex-wrap items-center gap-1.5">
              {STICK_COLORS.map((c) => {
                const on = !effects.auto && effects.stickColor === c.hex;
                return (
                  <button key={c.hex} type="button" aria-pressed={on} aria-label={tx('Lightstick màu {name}', { name: c.name })} title={c.name}
                    onClick={() => setEffects((e) => ({ ...e, sticks: true, auto: false, stickColor: c.hex }))}
                    className={`h-7 w-7 rounded-full border-2 focus-visible:outline-2 focus-visible:outline-white ${on ? 'border-white' : 'border-white/20'}`}
                    style={{ background: c.hex, boxShadow: on ? `0 0 12px ${c.hex}` : 'none' }} />
                );
              })}
              <button type="button" aria-pressed={Boolean(effects.auto)} title={tx('Màu đèn sân khấu và lightstick tự chuyển đổi')}
                onClick={() => setEffects((e) => ({ ...e, sticks: true, auto: !e.auto }))}
                className={`ml-1 h-11 rounded-full border px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-white ${effects.auto ? 'border-white bg-white text-black' : 'border-white/25 hover:bg-white/15'}`}>
                {tx('Tự đổi màu')}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom right: the song, and the player when it is not on the stage screen */}
      <div className={`${panel} absolute right-4 top-[6.75rem] w-[13.5rem] p-2.5 md:bottom-6 md:right-8 md:top-auto ${bare ? 'hidden' : ''}`}>
        <form onSubmit={applySong} className="flex flex-col gap-2">
          <label htmlFor="song" className="text-xs font-semibold text-white/70">{tx('Nhạc từ YouTube')}</label>
          <div className="flex gap-1.5">
            <input id="song" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://youtu.be/..."
              className="h-9 min-w-0 flex-1 rounded-full border border-white/20 bg-white/10 px-3 text-xs outline-none focus:border-white/60" />
            <button type="submit" className="h-9 shrink-0 rounded-full bg-white px-3 text-xs font-bold text-black">{tx('Dùng')}</button>
          </div>
        </form>
        {songError && <p role="alert" className="mt-2 text-xs text-brand">{songError}</p>}
        {videoId && !ledOn && <div ref={cornerSlot} className="mt-2 h-[200px] w-[194px] rounded-xl bg-black" />}
        {withSong && (phase === 'playing' || phase === 'paused') && (
          <>
            <button type="button" aria-pressed={onLed} onClick={() => setOnLed((v) => !v)} className={`${btn} mt-2 h-9 w-full px-3 text-xs`}>
              {onLed ? tx('Đưa video về góc') : tx('Chiếu video lên LED')}
            </button>
            {screens.length > 1 && (
              <button type="button" aria-pressed={allLeds} onClick={() => setAllLeds((v) => !v)} className={`${btn} mt-2 h-9 w-full px-3 text-xs`}>
                {allLeds ? tx('Chỉ chiếu LED giữa') : tx('Chiếu lên tất cả LED')}
              </button>
            )}
            {ledOn && <p className="mt-2 text-xs leading-snug text-white/55">{tx('Video có quảng cáo hoặc chưa chạy? Đưa video về góc để bấm trực tiếp.')}</p>}
          </>
        )}
        {!videoId && <p className="mt-2 text-xs leading-snug text-white/55">{tx('Chưa có nhạc: show chạy với nhịp có sẵn trong {time}.', { time: formatClock(DEFAULT_LENGTH) })}</p>}
      </div>
    </div>
  );
}
