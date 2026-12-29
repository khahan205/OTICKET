import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Field, FormError } from '../components/AuthLayout.jsx';
import Icon from '../components/Icon.jsx';
import Img from '../components/Img.jsx';
import QrCode from '../components/QrCode.jsx';
import Steps from '../components/Steps.jsx';
import { btnOutline, btnPrimary } from '../components/ui.js';
import { formatCountdown, formatDateTime, formatPrice, posterSources } from '../format.js';
import { DIFFICULTY, GRADE_STYLE, formatDuration, gradeRun, savePractice } from '../lib/rush.js';
import useCountdown from '../useCountdown.js';
import SeatSelection from './SeatSelection.jsx';
import { tx, tmap } from '../i18n.jsx';
import { VinylLoader } from '../components/Concert.jsx';

const card = 'rounded-2xl border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface';
const METHODS = tmap([
  { code: 'card', label: 'Thẻ ngân hàng' },
  { code: 'ewallet', label: 'Ví điện tử' },
  { code: 'bank_transfer', label: 'Chuyển khoản (QR)' },
]);
const ORDER = ['easy', 'normal', 'hard', 'insane'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const today = () => new Date().toISOString().slice(0, 10);
const now = () => Date.now() / 1000;

// Rush practice for one event: setup -> waiting room + seat picking (the real seat page in practice mode)
// -> holder info -> payment -> result. Nothing is sent to the server except reading the event and its seat map.
export default function PracticeRun() {
  const { key } = useParams();
  const { user } = useAuth();
  const [ev, setEv] = useState(null);
  const [error, setError] = useState('');
  const [show, setShow] = useState(null);
  const [difficulty, setDifficulty] = useState('normal');
  const [stage, setStage] = useState('setup');
  const [attempt, setAttempt] = useState(0);
  const [sel, setSel] = useState(null);
  const [result, setResult] = useState(null);
  const t = useRef({});
  const cfg = DIFFICULTY[difficulty];

  useEffect(() => {
    setEv(null);
    setStage('setup');
    api(`/events/${key}`)
      .then((d) => {
        setEv(d);
        setShow(d.shows.find((s) => s.tiers.length && s.sale_state === 'on_sale') || d.shows.find((s) => s.tiers.length) || null);
      })
      .catch((e) => setError(e.message));
  }, [key]);

  useEffect(() => { window.scrollTo(0, 0); }, [stage]);

  const start = () => {
    t.current = { start: now(), retries: 0 };
    setSel(null);
    setResult(null);
    setAttempt((a) => a + 1);
    setStage('rush');
  };

  const finish = (ok, extra = {}) => {
    const T = t.current;
    const end = now();
    const r = {
      ok, difficulty, at: Date.now(), slug: ev.slug, title: ev.title,
      queue: (T.select ?? end) - T.start,
      seat: T.select ? (T.hold ?? end) - T.select : 0,
      info: T.hold ? (T.info ?? end) - T.hold : 0,
      pay: T.info ? end - T.info : 0,
      retries: T.retries, lost: extra.lost ?? sel?.lost ?? 0,
      tickets: sel ? sel.seats.length + sel.standing.reduce((a, s) => a + s.qty, 0) : 0,
      reason: extra.reason,
    };
    r.active = r.seat + r.info + r.pay;
    r.total = end - T.start;
    r.grade = gradeRun(r, cfg);
    savePractice(r);
    setResult(r);
    setStage('result');
  };

  const practice = useMemo(() => ({
    key: show?.slug,
    difficulty,
    onEnterSelect: () => { t.current.select = now(); },
    onHold: (s) => { t.current.hold = now(); setSel(s); setStage('holder'); },
    onFail: (_why, lost) => finish(false, { reason: tx('Hết thời gian chọn ghế'), lost }),
    onQuit: () => setStage('setup'),
  }), [show, difficulty]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/luyen-san-ve" className="underline">{tx('Quay lại')}</Link></p>;
  if (!ev) return <VinylLoader label={tx('Đang tải sự kiện…')} />;

  if (stage === 'rush') return <SeatSelection key={attempt} practice={practice} />;
  if (stage === 'holder' || stage === 'pay') {
    return (
      <Checkout stage={stage} sel={sel} cfg={cfg} user={user} holdStart={t.current.hold}
        onInfo={() => { t.current.info = now(); setStage('pay'); }}
        onRetry={() => { t.current.retries += 1; }}
        onPaid={() => finish(true)}
        onExpire={() => finish(false, { reason: tx('Hết thời gian giữ chỗ') })}
        onQuit={() => setStage('setup')} />
    );
  }
  if (stage === 'result') {
    return <Result r={result} ev={ev} sel={sel} cfg={cfg} onAgain={start}
      onHarder={ORDER.indexOf(difficulty) < 3 ? () => { setDifficulty(ORDER[ORDER.indexOf(difficulty) + 1]); setStage('setup'); } : null} />;
  }

  // Setup
  const playable = ev.shows.filter((s) => s.tiers.length);
  return (
    <div className="flex flex-col gap-6">
      <Link to="/luyen-san-ve" className="self-start text-sm underline">{tx('← Luyện săn vé')}</Link>
      <div className="flex flex-col gap-6 lg:flex-row">
        <div className={`${card} flex min-w-0 flex-1 flex-col gap-6 p-6`}>
          <div className="flex gap-5">
            <Img sources={posterSources(ev)} seed={ev.slug} className="hidden h-36 w-28 shrink-0 rounded-xl sm:block" />
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#B00818] dark:text-brand-soft">{tx('Luyện săn vé')}</p>
              <h1 className="mt-1 text-2xl font-bold">{ev.title}</h1>
              <p className="mt-1 text-sm text-muted dark:text-muted-night">{ev.venue.name}</p>
            </div>
          </div>

          {playable.length === 0 ? (
            <p className="rounded-xl bg-neutral-100 p-4 text-base dark:bg-night-line">{tx('Sự kiện này chưa có sơ đồ ghế nên chưa luyện được. Hãy chọn sự kiện khác.')}</p>
          ) : (
            <>
              {playable.length > 1 && (
                <fieldset>
                  <legend className="mb-3 text-base font-bold">{tx('Suất diễn')}</legend>
                  <div className="flex flex-wrap gap-3">
                    {playable.map((s) => (
                      <button key={s.slug} type="button" aria-pressed={show?.slug === s.slug} onClick={() => setShow(s)}
                        className={`rounded-xl border-2 px-4 py-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-brand ${
                          show?.slug === s.slug ? 'border-brand bg-brand/10' : 'border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-line'}`}>
                        <span className="block font-semibold">{s.title}</span>
                        <span className="text-muted dark:text-muted-night">{formatDateTime(s.starts_at)}</span>
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}

              <fieldset>
                <legend className="mb-3 text-base font-bold">{tx('Độ khó')}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {ORDER.map((d) => {
                    const c = DIFFICULTY[d];
                    return (
                      <button key={d} type="button" aria-pressed={difficulty === d} onClick={() => setDifficulty(d)}
                        className={`rounded-xl border-2 p-4 text-left focus-visible:outline-2 focus-visible:outline-brand ${
                          difficulty === d ? 'border-brand bg-brand/10' : 'border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-line'}`}>
                        <span className="flex items-center justify-between gap-2 text-base font-bold">{c.label}
                          <span className="flex gap-0.5" aria-hidden="true">
                            {ORDER.map((x, i) => <span key={x} className={`h-2 w-4 rounded-full ${i <= ORDER.indexOf(d) ? 'bg-[#E53935]' : 'bg-neutral-300 dark:bg-night-line'}`} />)}
                          </span>
                        </span>
                        <span className="mt-1 block text-sm text-muted dark:text-muted-night">{c.note}</span>
                        <span className="mt-2 block text-xs text-muted dark:text-muted-night">
                          {tx('Chọn ghế')} {Math.round(c.select / 60)} {tx('phút · giữ chỗ')} {Math.round(c.hold / 60)} {tx('phút')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <button type="button" onClick={start} disabled={!show} className={`${btnPrimary} self-start disabled:opacity-50`}>
                <Icon name="target" className="h-5 w-5" /> {tx('Bắt đầu luyện tập')}
              </button>
            </>
          )}
        </div>

        <aside className={`${card} h-fit w-full p-6 lg:w-[24rem] lg:shrink-0`}>
          <h2 className="text-lg font-bold">{tx('Lưu ý khi luyện')}</h2>
          <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-sm text-muted dark:text-muted-night">
            <li>{tx('Mọi bước giống hệt khi mua thật, nhưng không giữ ghế thật và không thanh toán thật.')}</li>
            <li>{tx('Người mua khác là giả lập: họ giành ghế gần sân khấu trước và tập trung vào khu bạn đang xem.')}</li>
            <li>{tx('Lúc bấm giữ ghế, đôi khi có người nhanh tay hơn bạn vài giây.')}</li>
            <li>{tx('Điểm được tính từ lúc vào chọn ghế đến lúc thanh toán xong. Thời gian xếp hàng là may rủi nên không tính.')}</li>
          </ul>
          {show && (
            <>
              <h3 className="mt-5 text-sm font-bold">{tx('Hạng vé')}</h3>
              <ul className="mt-2 flex flex-col gap-2 text-sm">
                {show.tiers.map((tr) => (
                  <li key={tr.id} className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: tr.color }} />{tr.name}</span>
                    <b>{formatPrice(tr.price)}</b>
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

function Summary({ sel }) {
  return (
    <section aria-labelledby="sum-h" className={`${card} p-6`}>
      <h2 id="sum-h" className="text-lg font-bold">{sel.event.title}</h2>
      <p className="text-sm text-muted dark:text-muted-night">{sel.venue.name} · {formatDateTime(sel.event.starts_at)}</p>
      <ul className="mt-4 flex flex-col gap-2 text-sm">
        {sel.seats.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: s.color }} />{s.label} <span className="text-muted dark:text-muted-night">· {s.tier}</span></span>
            <b>{formatPrice(s.price)}</b>
          </li>
        ))}
        {sel.standing.map((s) => (
          <li key={s.zone} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: s.color }} />{s.zone} × {s.qty}</span>
            <b>{formatPrice(s.price * s.qty)}</b>
          </li>
        ))}
      </ul>
      <p className="mt-4 flex items-center justify-between border-t border-neutral-200 pt-4 text-lg dark:border-night-line">
        <span>{tx('Tổng cộng')}</span><b>{formatPrice(sel.total)}</b>
      </p>
    </section>
  );
}

// Steps 2 and 3 of the practice run, mirroring the real holder-info and payment pages
function Checkout({ stage, sel, cfg, user, holdStart, onInfo, onRetry, onPaid, onExpire, onQuit }) {
  const [code] = useState(() => `LT${Math.floor(Math.random() * 900000 + 100000)}`);
  const [form, setForm] = useState({ full_name: user?.full_name || '', dob: '', id_number: '', email: user?.email || '', phone: user?.phone || '' });
  const [agree, setAgree] = useState(false);
  const [err, setErr] = useState('');
  const [method, setMethod] = useState('bank_transfer');
  const [busy, setBusy] = useState(false);
  const [failedOnce, setFailedOnce] = useState(false);
  const [holdSeconds] = useState(() => Math.max(1, Math.round(cfg.hold - (Date.now() / 1000 - holdStart))));
  const left = useCountdown(holdSeconds);
  const set = (k, clean = (v) => v) => (e) => setForm((f) => ({ ...f, [k]: clean(e.target.value) }));

  useEffect(() => { if (left === 0 && !busy) onExpire(); }, [left, busy, onExpire]);

  const submitInfo = (e) => {
    e.preventDefault();
    if (form.full_name.trim().length < 2) return setErr(tx('Họ tên cần ít nhất 2 ký tự'));
    if (!form.dob) return setErr(tx('Vui lòng nhập ngày sinh'));
    if (!/^\d{12}$/.test(form.id_number)) return setErr(tx('Số CCCD phải gồm đúng 12 chữ số'));
    if (!EMAIL_RE.test(form.email)) return setErr(tx('Email không hợp lệ'));
    if (!/^0\d{9}$/.test(form.phone.replace(/\D/g, ''))) return setErr(tx('Số điện thoại cần 10 chữ số, bắt đầu bằng 0'));
    if (!agree) return setErr(tx('Bạn cần xác nhận thông tin trước khi tiếp tục'));
    setErr('');
    onInfo();
    return undefined;
  };

  const pay = async () => {
    setBusy(true);
    setErr('');
    await new Promise((r) => setTimeout(r, 1200 + Math.random() * 1800));
    // Overloaded gateway: the first attempt may be dropped on harder levels
    if (!failedOnce && Math.random() < cfg.payFail) {
      setFailedOnce(true);
      onRetry();
      setErr(tx('Cổng thanh toán đang quá tải, giao dịch chưa được thực hiện. Vui lòng thử lại.'));
      setBusy(false);
      return;
    }
    onPaid();
  };

  return (
    <div className="flex flex-col gap-6">
      <Steps current={stage === 'holder' ? 2 : 3} />
      <div>
        <button type="button" onClick={onQuit} className="text-sm underline">{tx('← Dừng luyện tập')}</button>
        <h1 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold">
          {stage === 'holder' ? tx('Thông tin người nhận vé') : tx('Thanh toán')}
          <span className="rounded-lg bg-brand/15 px-2.5 py-1 text-sm font-semibold text-[#B00818] dark:text-brand-soft">{tx('Luyện tập ·')} {cfg.label}</span>
        </h1>
        <p className="mt-1 text-sm text-muted dark:text-muted-night">{tx('Đơn hàng')} {code}</p>
      </div>
      <p className={`rounded-2xl border p-4 text-base ${left <= 60 ? 'border-[#E53935]' : 'border-brand'}`}>
        {tx('Chỗ của bạn đang được giữ, còn')} <b className={left <= 60 ? 'text-[#E53935]' : ''}>{formatCountdown(left)}</b>{tx('. Hãy hoàn tất trước khi hết giờ.')}
      </p>

      <div className="flex flex-col gap-6 lg:flex-row">
        {stage === 'holder' ? (
          <form onSubmit={submitInfo} className={`${card} flex min-w-0 flex-1 flex-col gap-5 p-6`} noValidate>
            <div className="rounded-xl bg-neutral-100 p-4 text-sm dark:bg-night-line">
              <p className="font-semibold">{tx('Vé chính chủ')}</p>
              <p className="mt-1 text-muted dark:text-muted-night">{tx('Đây là bản luyện tập: thông tin bạn nhập không được gửi hay lưu ở đâu cả. Có thể nhập thông tin giả.')}</p>
            </div>
            <Field label={tx('Họ và tên (như trên CCCD)')} required maxLength={100} value={form.full_name} onChange={set('full_name')} placeholder={tx('Nguyễn Văn A')} />
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label={tx('Ngày tháng năm sinh')} type="date" required min="1900-01-01" max={today()} value={form.dob} onChange={set('dob')} />
              <Field label={tx('Số CCCD')} inputMode="numeric" autoComplete="off" required maxLength={12} value={form.id_number}
                onChange={set('id_number', (v) => v.replace(/\D/g, '').slice(0, 12))} placeholder={tx('12 chữ số')} hint={tx('Căn cước công dân gồm 12 chữ số')} />
              <Field label={tx('Email nhận vé')} type="email" required value={form.email} onChange={set('email')} placeholder="ten@email.com" />
              <Field label={tx('Số điện thoại')} type="tel" required value={form.phone} onChange={set('phone')} placeholder="09xx xxx xxx" />
            </div>
            <label className="flex items-start gap-3 text-sm">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
              <span>{tx('Tôi xác nhận thông tin trên là chính xác để phát hành vé chính chủ và đối chiếu khi vào cổng.')}</span>
            </label>
            <FormError message={err} />
            <button type="submit" className={`${btnPrimary} self-start`}>{tx('Tiếp tục thanh toán')}</button>
          </form>
        ) : (
          <div className="flex min-w-0 flex-1 flex-col gap-5">
            <section aria-labelledby="pm" className={`${card} p-6`}>
              <h2 id="pm" className="mb-4 text-xl font-bold">{tx('Phương thức thanh toán')}</h2>
              <div role="group" aria-labelledby="pm" className="grid gap-3 sm:grid-cols-3">
                {METHODS.map((m) => (
                  <button key={m.code} type="button" aria-pressed={method === m.code} onClick={() => setMethod(m.code)}
                    className={`h-16 rounded-xl border-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
                      method === m.code ? 'border-brand bg-brand/10' : 'border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-line'}`}>
                    {m.label}
                  </button>
                ))}
              </div>
              {method === 'card' ? (
                <p className="mt-5 rounded-xl bg-neutral-100 p-4 text-sm dark:bg-night-line">{tx('Bản luyện tập không nhận thông tin thẻ.')} <b>{tx('Đừng nhập số thẻ thật')}</b>.</p>
              ) : (
                <div className="mt-5 flex flex-wrap items-center gap-5">
                  <QrCode value={`OTICKET-LUYEN-TAP|${method}|${code}|${sel.total}`} label={tx('Mã QR luyện tập cho đơn {code}', { code })} size={150} />
                  <p className="max-w-xs text-sm text-muted dark:text-muted-night">{tx('Mã QR luyện tập, quét không chuyển tiền. Khi mua thật, bạn quét mã bằng ứng dụng ngân hàng rồi xác nhận.')}</p>
                </div>
              )}
              <FormError message={err} />
              <button type="button" onClick={pay} disabled={busy} className={`${btnPrimary} mt-5 disabled:opacity-50`}>
                {busy ? tx('Đang xử lý giao dịch…') : tx('Thanh toán {v0}', { v0: formatPrice(sel.total) })}
              </button>
            </section>
          </div>
        )}
        <div className="w-full lg:w-[26rem] lg:shrink-0"><Summary sel={sel} /></div>
      </div>
    </div>
  );
}

function Result({ r, ev, sel, cfg, onAgain, onHarder }) {
  const phases = [
    { k: 'queue', label: tx('Xếp hàng'), note: tx('Không tính điểm') },
    { k: 'seat', label: tx('Chọn và giữ ghế') },
    { k: 'info', label: tx('Điền thông tin') },
    { k: 'pay', label: tx('Thanh toán') },
  ];
  const slowest = ['seat', 'info', 'pay'].reduce((a, b) => (r[b] > r[a] ? b : a), 'seat');
  const TIP = {
    seat: tx('Bạn mất nhiều thời gian nhất ở bước chọn ghế. Hãy chọn sẵn khu và một vài ghế dự phòng trước giờ mở bán.'),
    info: tx('Bước điền thông tin còn chậm. Hãy chuẩn bị sẵn số CCCD, ngày sinh và số điện thoại để nhập thật nhanh.'),
    pay: tx('Bước thanh toán còn chậm. Mở sẵn ứng dụng ngân hàng và đảm bảo tài khoản đủ tiền trước khi săn vé.'),
  };
  const max = Math.max(...phases.map((p) => r[p.k]), 1);

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className={`${card} overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-5 bg-[#1c1c1f] p-6 text-white">
          <span className={`flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl text-5xl font-black ${GRADE_STYLE[r.grade]}`}>{r.grade}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-soft">{tx('Kết quả luyện tập ·')} {cfg.label}</p>
            <h1 className="mt-1 text-2xl font-bold">{r.ok ? tx('Săn vé thành công!') : tx('Săn vé thất bại')}</h1>
            <p className="mt-1 text-sm text-neutral-300">
              {r.ok ? tx('Bạn đã có {tickets} vé {title} sau {v2}.', { tickets: r.tickets, title: ev.title, v2: formatDuration(r.total) }) : tx('{reason}. Đừng nản, thử lại nhé!', { reason: r.reason })}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-4 p-6">
          <h2 className="text-lg font-bold">{tx('Thời gian từng bước')}</h2>
          <ul className="flex flex-col gap-3">
            {phases.map((p) => (
              <li key={p.k}>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold">{p.label}{p.note && <span className="font-normal text-muted dark:text-muted-night"> · {p.note}</span>}</span>
                  <span className="tabular-nums">{r[p.k] ? formatDuration(r[p.k]) : '—'}</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-200 dark:bg-night-line">
                  <div className={`h-full rounded-full ${p.k === 'queue' ? 'bg-neutral-400' : 'bg-brand'}`} style={{ width: `${(r[p.k] / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl bg-neutral-100 p-3 dark:bg-night-line"><dt className="text-xs text-muted dark:text-muted-night">{tx('Thời gian tính điểm')}</dt><dd className="text-lg font-bold">{formatDuration(r.active)}</dd></div>
            <div className="rounded-xl bg-neutral-100 p-3 dark:bg-night-line"><dt className="text-xs text-muted dark:text-muted-night">{tx('Ghế bị giành mất')}</dt><dd className="text-lg font-bold">{r.lost}</dd></div>
            <div className="rounded-xl bg-neutral-100 p-3 dark:bg-night-line"><dt className="text-xs text-muted dark:text-muted-night">{tx('Lần thanh toán lại')}</dt><dd className="text-lg font-bold">{r.retries}</dd></div>
          </dl>
          <p className="rounded-xl border border-brand p-4 text-sm">
            <b>{tx('Gợi ý:')}</b> {r.ok ? TIP[slowest] : tx('Hãy quyết định nhanh hơn: chọn một khu, bấm ghế còn trống gần nhất rồi giữ chỗ ngay, chọn ghế đẹp hơn sau cũng không kịp.')}
          </p>
        </div>
      </div>

      {r.ok && sel && (
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#232327] to-[#3a0a12] p-6 text-white">
          <p className="text-xs font-bold uppercase tracking-[0.25em] text-brand-soft">{tx('Vé luyện tập · không có giá trị sử dụng')}</p>
          <p className="mt-2 text-xl font-bold">{sel.event.title}</p>
          <p className="text-sm text-neutral-300">{sel.venue.name} · {formatDateTime(sel.event.starts_at)}</p>
          <p className="mt-4 flex flex-wrap gap-2">
            {sel.seats.map((s) => <span key={s.label} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold">{s.label}</span>)}
            {sel.standing.map((s) => <span key={s.zone} className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold">{s.zone} × {s.qty}</span>)}
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onAgain} className={btnPrimary}><Icon name="repeat" className="h-5 w-5" /> {tx('Luyện lại')}</button>
        {onHarder && r.ok && <button type="button" onClick={onHarder} className={btnOutline}>{tx('Thử độ khó cao hơn')}</button>}
        <Link to="/luyen-san-ve" className={btnOutline}>{tx('Chọn sự kiện khác')}</Link>
      </div>
    </div>
  );
}
