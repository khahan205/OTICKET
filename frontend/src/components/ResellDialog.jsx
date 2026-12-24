import { useEffect, useRef, useState } from 'react';
import { post } from '../api.js';
import { formatPrice } from '../format.js';
import { btnOutline, btnPrimary, fieldClass } from './ui.js';
import { tx } from '../i18n.jsx';

// Dialog to list a ticket for resale. The max price is set by the event (as a % of the original price).
export default function ResellDialog({ ticket, onClose, onDone }) {
  const ref = useRef(null);
  const { face_price: face, max_price: max, max_price_pct: pct } = ticket.resale;
  const [price, setPrice] = useState(String(Math.min(face, max)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // See the note in PinDialog: do not call close() on cleanup
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await post(`/tickets/${ticket.id}/resell`, { price: Number(price) });
      onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="rs-title"
      className="m-auto w-[min(32rem,92vw)] rounded-3xl border border-neutral-200 bg-white p-0 text-ink backdrop:bg-black/70 dark:border-night-line dark:bg-night-surface dark:text-neutral-100">
      <form onSubmit={submit} className="flex flex-col gap-5 p-7">
        <div>
          <h2 id="rs-title" className="text-2xl font-bold">{tx('Bán lại vé')} {ticket.seat_label}</h2>
          <p className="text-sm text-muted dark:text-muted-night">{ticket.event_title} · {ticket.zone_name} · {ticket.tier_name}</p>
        </div>
        <dl className="grid grid-cols-2 gap-4 rounded-xl bg-neutral-100 p-4 text-sm dark:bg-night-line">
          <div><dt className="text-muted dark:text-muted-night">{tx('Giá gốc')}</dt><dd className="font-bold">{formatPrice(face)}</dd></div>
          <div><dt className="text-muted dark:text-muted-night">{tx('Giá tối đa (')}{pct}%)</dt><dd className="font-bold">{formatPrice(max)}</dd></div>
        </dl>
        <label className="flex flex-col gap-2 text-sm text-muted dark:text-muted-night">
          {tx('Giá bán (VND, số tròn nghìn)')}
          <input type="number" inputMode="numeric" min={10000} max={max} step={1000} required value={price}
            onChange={(e) => setPrice(e.target.value)} className={`${fieldClass} text-ink dark:text-neutral-100`} />
        </label>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted dark:text-muted-night">
          <li>{tx('Trong lúc rao bán, mã QR của vé bị khóa.')}</li>
          <li>{tx('Khi có người mua, vé cũ của bạn bị vô hiệu và người mua nhận vé mới mang tên họ.')}</li>
          <li>{tx('Bạn có thể ngừng rao bán bất cứ lúc nào, trừ khi đang có người thanh toán.')}</li>
        </ul>
        {error && <p role="alert" className="rounded-xl border border-brand px-4 py-3 text-sm">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={`${btnPrimary} disabled:opacity-50`}>{busy ? tx('Đang đăng…') : tx('Đăng bán')}</button>
          <button type="button" onClick={onClose} className={btnOutline}>{tx('Hủy')}</button>
        </div>
      </form>
    </dialog>
  );
}
