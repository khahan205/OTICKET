import jsQR from 'jsqr';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, post } from '../api.js';
import { useAuth } from '../auth.jsx';
import Icon from '../components/Icon.jsx';
import { btnOutline, btnPrimary, fieldClass } from '../components/ui.js';
import { formatDateTime } from '../format.js';

// CHECK-IN PAGE (staff / admin): choose a show, scan the QR code on the customer's ticket with the camera,
// compare the holder's name with their ID, then press the admit button. Without a camera, paste / type the ticket code.

const VERDICT = {
  ok: { tone: 'ok', title: 'VÉ HỢP LỆ', hint: 'Đối chiếu tên chủ vé với CCCD rồi bấm Cho vào.' },
  checked_in: { tone: 'ok', title: 'ĐÃ CHO VÀO', hint: 'Vé đã được đánh dấu sử dụng.' },
  used: { tone: 'bad', title: 'VÉ ĐÃ ĐƯỢC SỬ DỤNG', hint: 'Vé này đã vào cổng trước đó. Không cho vào lần hai.' },
  wrong_event: { tone: 'bad', title: 'SAI SỰ KIỆN / SAI SUẤT', hint: 'Vé này thuộc sự kiện hoặc suất diễn khác.' },
  resold: { tone: 'bad', title: 'VÉ ĐÃ BÁN LẠI', hint: 'Mã này đã hết hiệu lực vì vé đã được chuyển cho người khác.' },
  cancelled: { tone: 'bad', title: 'VÉ ĐÃ HỦY', hint: 'Vé không còn hiệu lực.' },
  listed: { tone: 'warn', title: 'VÉ ĐANG RAO BÁN LẠI', hint: 'Chủ vé cần ngừng rao bán trong ứng dụng trước khi vào cổng.' },
  not_found: { tone: 'bad', title: 'KHÔNG TÌM THẤY VÉ', hint: 'Mã QR không phải vé OTICKET hoặc đã bị sửa.' },
};
const TONE = {
  ok: 'border-brand bg-brand/15',
  warn: 'border-amber-400 bg-amber-400/15',
  bad: 'border-red-500 bg-red-500/15',
};

// Extract the ticket code (32 hex chars) from the QR content or a pasted string
const extractCode = (text) => String(text).toLowerCase().match(/[0-9a-f]{32}/)?.[0] ?? '';

function Scanner({ onCode, paused }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [state, setState] = useState('starting'); // starting | on | denied | none
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    let stream;
    let raf = 0;
    let stopped = false;
    let last = { code: '', at: 0 };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { setState('none'); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch {
        setState('denied');
        return;
      }
      if (stopped) { stream.getTracks().forEach((t) => t.stop()); return; }
      const video = videoRef.current;
      video.srcObject = stream;
      await video.play().catch(() => {});
      setState('on');
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const tick = () => {
        if (stopped) return;
        if (!pausedRef.current && video.readyState >= 2 && video.videoWidth) {
          // Downscale the frame for fast scanning on phones
          const scale = Math.min(1, 640 / video.videoWidth);
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const qr = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
          const code = qr && extractCode(qr.data);
          // The same code is only processed once every 3 seconds
          if (code && (code !== last.code || Date.now() - last.at > 3000)) {
            last = { code, at: Date.now() };
            onCodeRef.current(code);
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} playsInline muted className="h-full w-full object-cover" aria-label="Camera quét mã QR" />
      <canvas ref={canvasRef} className="hidden" />
      {state === 'on' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <div className={`h-3/5 w-3/5 max-w-72 rounded-2xl border-4 ${paused ? 'border-white/30' : 'border-brand shadow-[0_0_30px_rgb(226_10_33/0.5)]'}`} />
        </div>
      )}
      {state !== 'on' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-white">
          <Icon name="scan" className="h-10 w-10" />
          <p className="text-base font-semibold">
            {state === 'starting' && 'Đang bật camera…'}
            {state === 'denied' && 'Chưa được phép dùng camera'}
            {state === 'none' && 'Thiết bị này không có camera'}
          </p>
          {state === 'denied' && <p className="text-sm text-neutral-300">Hãy cho phép camera trong cài đặt trình duyệt (cần mở web qua HTTPS hoặc localhost), hoặc nhập mã vé bên dưới.</p>}
        </div>
      )}
    </div>
  );
}

export default function Checkin() {
  const { user } = useAuth();
  const [events, setEvents] = useState(null);
  const [eventId, setEventId] = useState(() => { try { return Number(localStorage.getItem('checkin_event')) || ''; } catch { return ''; } });
  const [camera, setCamera] = useState(true);
  const [manual, setManual] = useState('');
  const [result, setResult] = useState(null); // { verdict, ticket, code }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  const allowed = user?.role === 'staff' || user?.role === 'admin';

  const loadEvents = useCallback(() => api('/checkin/events').then(setEvents).catch((e) => setError(e.message)), []);
  useEffect(() => { if (allowed) loadEvents(); }, [allowed, loadEvents]);
  useEffect(() => { try { if (eventId) localStorage.setItem('checkin_event', String(eventId)); } catch { /* ignore */ } }, [eventId]);

  const scan = useCallback(async (code) => {
    if (!eventId || busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await post('/checkin/scan', { event_id: Number(eventId), code });
      setResult({ ...r, code });
      try { navigator.vibrate?.(r.verdict === 'ok' ? 80 : [60, 60, 60]); } catch { /* ignore */ }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }, [eventId, busy]);

  const confirm = async () => {
    setBusy(true);
    try {
      const r = await post('/checkin/confirm', { event_id: Number(eventId), code: result.code });
      setResult({ ...r, code: result.code });
      setCount((n) => n + 1);
      loadEvents();
    } catch (e) {
      if (e.data?.verdict) setResult({ verdict: e.data.verdict, ticket: e.data.ticket, code: result.code });
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const next = () => { setResult(null); setManual(''); setError(''); };
  const submitManual = (e) => {
    e.preventDefault();
    const code = extractCode(manual);
    if (!code) { setError('Mã vé gồm 32 ký tự (0-9, a-f)'); return; }
    scan(code);
  };

  if (!allowed) {
    return (
      <div>
        <h1 className="text-2xl font-bold">Soát vé</h1>
        <p className="mt-3 text-base text-muted dark:text-muted-night">Chỉ nhân viên soát vé hoặc quản trị viên mới dùng được trang này.</p>
      </div>
    );
  }

  const current = events?.find((e) => e.id === Number(eventId));
  const v = result && VERDICT[result.verdict];
  const t = result?.ticket;

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <h1 className="text-3xl font-extrabold">Soát vé</h1>

      <label className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Suất diễn đang soát</span>
        <select className={fieldClass} value={eventId} onChange={(e) => { setEventId(Number(e.target.value) || ''); next(); }}>
          <option value="">— Chọn suất diễn —</option>
          {events?.map((e) => (
            <option key={e.id} value={e.id}>{e.parent_title ? `${e.parent_title} · ` : ''}{e.title} · {formatDateTime(e.starts_at)}</option>
          ))}
        </select>
        {events && !events.length && <span className="text-sm text-muted dark:text-muted-night">Không có suất diễn nào trong 60 ngày tới.</span>}
      </label>

      {current && (
        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-xl bg-neutral-100 p-3 dark:bg-night-surface"><p className="text-2xl font-extrabold">{current.checked_in}</p><p className="text-xs text-muted dark:text-muted-night">Đã vào cổng</p></div>
          <div className="rounded-xl bg-neutral-100 p-3 dark:bg-night-surface"><p className="text-2xl font-extrabold">{current.total - current.checked_in}</p><p className="text-xs text-muted dark:text-muted-night">Chưa vào</p></div>
          <div className="rounded-xl bg-neutral-100 p-3 dark:bg-night-surface"><p className="text-2xl font-extrabold">{count}</p><p className="text-xs text-muted dark:text-muted-night">Bạn đã soát</p></div>
        </div>
      )}

      {eventId && (
        <>
          {camera && <Scanner onCode={scan} paused={Boolean(result) || busy} />}
          <button type="button" onClick={() => setCamera((c) => !c)} className={`${btnOutline} h-11 self-start text-sm`}>
            {camera ? 'Tắt camera' : 'Bật camera'}
          </button>

          {result && v && (
            <section aria-live="assertive" className={`flex flex-col gap-3 rounded-2xl border-4 p-5 ${TONE[v.tone]}`}>
              <p className="text-2xl font-extrabold">{v.title}</p>
              <p className="text-sm">{v.hint}</p>
              {t && (
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div className="col-span-2"><dt className="text-muted dark:text-muted-night">Chủ vé</dt><dd className="text-xl font-bold">{t.holder_name || '—'}</dd></div>
                  <div><dt className="text-muted dark:text-muted-night">CCCD</dt><dd className="font-bold">{t.holder_id_masked || '—'}</dd></div>
                  <div><dt className="text-muted dark:text-muted-night">Vị trí</dt><dd className="font-bold">{t.seat_label}</dd></div>
                  <div><dt className="text-muted dark:text-muted-night">Khu</dt><dd className="font-bold">{t.zone_name}</dd></div>
                  <div><dt className="text-muted dark:text-muted-night">Hạng vé</dt><dd className="font-bold">{t.tier_name}</dd></div>
                  {result.verdict === 'wrong_event' && (
                    <div className="col-span-2"><dt className="text-muted dark:text-muted-night">Vé của</dt><dd className="font-bold">{t.event_title} · {formatDateTime(t.starts_at)}</dd></div>
                  )}
                  {t.checked_in_at && (
                    <div className="col-span-2"><dt className="text-muted dark:text-muted-night">Vào cổng lúc</dt><dd className="font-bold">{formatDateTime(t.checked_in_at)}{t.checked_in_by_name ? ` · ${t.checked_in_by_name}` : ''}</dd></div>
                  )}
                </dl>
              )}
              <div className="flex flex-wrap gap-3">
                {result.verdict === 'ok' && (
                  <button type="button" onClick={confirm} disabled={busy} className={`${btnPrimary} flex-1 disabled:opacity-50`}>{busy ? 'Đang xử lý…' : 'Cho vào'}</button>
                )}
                <button type="button" onClick={next} className={`${btnOutline} flex-1`}>{result.verdict === 'ok' ? 'Từ chối' : 'Quét vé tiếp'}</button>
              </div>
            </section>
          )}

          <form onSubmit={submitManual} className="flex gap-2" aria-label="Nhập mã vé">
            <input className={`${fieldClass} h-12`} value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Hoặc dán / gõ mã vé" aria-label="Mã vé" />
            <button type="submit" disabled={busy} className={`${btnOutline} h-12 shrink-0 text-sm`}>Kiểm tra</button>
          </form>
          {error && <p role="alert" className="rounded-xl border border-red-500 px-4 py-2 text-sm">{error}</p>}
        </>
      )}
    </div>
  );
}
