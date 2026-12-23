import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api, post } from '../api.js';
import { Field, FormError } from '../components/AuthLayout.jsx';
import OrderSummary from '../components/OrderSummary.jsx';
import Steps from '../components/Steps.jsx';
import { btnPrimary } from '../components/ui.js';
import { formatCountdown } from '../format.js';
import useCountdown from '../useCountdown.js';

const card = 'rounded-2xl border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface';
const EMPTY = { full_name: '', dob: '', id_number: '', email: '', phone: '' };
const today = () => new Date().toISOString().slice(0, 10);

// Step 2: ticket holder info (named tickets). The name is printed on the ticket, the ID is checked at the gate.
export default function HolderInfo() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(EMPTY);
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/orders/${code}`)
      .then((o) => {
        setOrder(o);
        setForm({ ...EMPTY, ...(o.holder || o.holder_suggest || {}) });
        setAgree(Boolean(o.holder));
      })
      .catch((e) => setLoadError(e.message));
  }, [code]);

  const left = useCountdown(order?.status === 'pending' ? order.seconds_left : undefined);
  const set = (key, clean = (v) => v) => (e) => setForm((f) => ({ ...f, [key]: clean(e.target.value) }));

  if (loadError) return <p role="alert" className="text-base">{loadError}. <Link to="/" className="underline">Về trang chủ</Link></p>;
  if (!order) return <p className="text-sm text-muted dark:text-muted-night">Đang tải…</p>;
  if (order.status !== 'pending') return <Navigate to={`/thanh-toan/${code}`} replace />;

  const backTo = order.kind === 'resale' ? `/su-kien/${order.event_slug}` : `/su-kien/${order.event_slug}/chon-ghe`;
  const ticketCount = order.items.length;

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!agree) { setError('Bạn cần xác nhận thông tin trước khi tiếp tục'); return; }
    setBusy(true);
    try {
      await post(`/orders/${code}/holder`, form);
      navigate(`/thanh-toan/${code}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Steps current={2} resale={order.kind === 'resale'} />
      <div>
        <h1 className="text-2xl font-bold">Thông tin người nhận vé</h1>
        <p className="mt-1 text-sm text-muted dark:text-muted-night">Đơn hàng {order.order_code}</p>
      </div>

      {left > 0 ? (
        <p className="rounded-2xl border border-brand p-4 text-base">
          Chỗ của bạn đang được giữ, còn <b>{formatCountdown(left)}</b>. Hãy hoàn tất trước khi hết giờ.
        </p>
      ) : (
        <p role="alert" className="rounded-2xl border border-brand p-4 text-base">
          Đã hết thời gian giữ chỗ. <Link to={backTo} className="font-semibold underline">Chọn lại</Link>
        </p>
      )}

      <div className="flex flex-col gap-6 lg:flex-row">
        <form onSubmit={submit} className={`${card} flex min-w-0 flex-1 flex-col gap-5 p-6`} noValidate>
          <div className="rounded-xl bg-neutral-100 p-4 text-sm dark:bg-night-line">
            <p className="font-semibold">Vé chính chủ</p>
            <p className="mt-1 text-muted dark:text-muted-night">
              {ticketCount > 1 ? `Cả ${ticketCount} vé trong đơn` : 'Vé'} sẽ mang tên người dưới đây. Khi vào cổng, ban tổ chức có thể
              yêu cầu xuất trình CCCD trùng khớp. Vé chỉ được chuyển nhượng qua chức năng bán lại chính thức (nếu sự kiện cho phép).
            </p>
          </div>

          <Field label="Họ và tên (như trên CCCD)" autoComplete="name" required maxLength={100}
            value={form.full_name} onChange={set('full_name')} placeholder="Nguyễn Văn A" />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Ngày tháng năm sinh" type="date" required min="1900-01-01" max={today()}
              value={form.dob} onChange={set('dob')} />
            <Field label="Số CCCD" inputMode="numeric" autoComplete="off" required maxLength={12}
              value={form.id_number} onChange={set('id_number', (v) => v.replace(/\D/g, '').slice(0, 12))}
              placeholder="12 chữ số" hint="Căn cước công dân gồm 12 chữ số" />
            <Field label="Email nhận vé" type="email" autoComplete="email" required
              value={form.email} onChange={set('email')} placeholder="ten@email.com" />
            <Field label="Số điện thoại" type="tel" autoComplete="tel" required
              value={form.phone} onChange={set('phone')} placeholder="09xx xxx xxx" />
          </div>

          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
            <span>Tôi xác nhận thông tin trên là chính xác và đồng ý để OTICKET dùng thông tin này để phát hành vé chính chủ và đối chiếu khi vào cổng.</span>
          </label>

          <FormError message={error} />
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={busy || left <= 0} className={`${btnPrimary} disabled:opacity-50`}>
              {busy ? 'Đang lưu…' : 'Tiếp tục thanh toán'}
            </button>
            <Link to={backTo} className="text-sm underline">Quay lại</Link>
          </div>
        </form>

        <div className="w-full lg:w-[26rem] lg:shrink-0">
          <OrderSummary order={order} />
        </div>
      </div>
    </div>
  );
}
