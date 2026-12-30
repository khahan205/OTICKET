import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { api, post } from '../api.js';
import Icon from '../components/Icon.jsx';
import OrderSummary from '../components/OrderSummary.jsx';
import QrCode from '../components/QrCode.jsx';
import Steps from '../components/Steps.jsx';
import { btnOutline, btnPrimary } from '../components/ui.js';
import { formatCountdown, formatDate, formatPrice } from '../format.js';
import useCountdown from '../useCountdown.js';
import { tx, tmap } from '../i18n.jsx';
import { VinylLoader } from '../components/Concert.jsx';

const card = 'rounded-[1.75rem] border border-black/10 bg-white dark:border-white/10 dark:bg-[#1c1c1f]';
const STATUS = tmap({ pending: 'Chờ thanh toán', paid: 'Đã thanh toán', cancelled: 'Đã hủy', expired: 'Đã hết hạn giữ chỗ', refunded: 'Đã hoàn tiền' });
const METHODS = tmap([
  { code: 'card', label: 'Thẻ ngân hàng' },
  { code: 'ewallet', label: 'Ví điện tử' },
  { code: 'bank_transfer', label: 'Chuyển khoản (QR)' },
]);

function HolderBox({ holder, editTo }) {
  return (
    <section aria-labelledby="holder" className={`${card} p-6`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="holder" className="text-xl font-bold">{tx('Người nhận vé')}</h2>
        {editTo && <Link to={editTo} className="text-sm font-semibold underline">{tx('Sửa')}</Link>}
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        <div><dt className="text-muted dark:text-muted-night">{tx('Họ tên')}</dt><dd className="font-semibold">{holder.full_name}</dd></div>
        <div><dt className="text-muted dark:text-muted-night">{tx('Ngày sinh')}</dt><dd className="font-semibold">{formatDate(holder.dob)}</dd></div>
        <div><dt className="text-muted dark:text-muted-night">{tx('Số CCCD')}</dt><dd className="font-semibold">{holder.id_number}</dd></div>
        <div><dt className="text-muted dark:text-muted-night">{tx('Điện thoại')}</dt><dd className="font-semibold">{holder.phone}</dd></div>
        <div className="sm:col-span-2"><dt className="text-muted dark:text-muted-night">Email</dt><dd className="font-semibold">{holder.email}</dd></div>
      </dl>
    </section>
  );
}

// SIMULATED payment QR code: the content is just a text describing the order, not a real bank code, so scanning it moves no money.
function PaymentQr({ order, method }) {
  const payload = `OTICKET-DEMO|${method}|${order.order_code}|${order.total_amount}`;
  return (
    <div className="mt-5 flex flex-col items-center gap-5 rounded-2xl border border-dashed border-black/15 p-5 sm:flex-row sm:items-start dark:border-white/10">
      <QrCode value={payload} size={200} label={tx('Mã QR thanh toán mô phỏng cho đơn {order_code}', { order_code: order.order_code })} />
      <dl className="flex flex-col gap-2 text-sm">
        <p className="text-base font-semibold">{method === 'ewallet' ? tx('Quét bằng ứng dụng ví điện tử') : tx('Quét bằng ứng dụng ngân hàng')}</p>
        <div><dt className="inline text-muted dark:text-muted-night">{tx('Người nhận:')} </dt><dd className="inline font-semibold">{tx('OTICKET (tài khoản demo)')}</dd></div>
        <div><dt className="inline text-muted dark:text-muted-night">{tx('Số tiền:')} </dt><dd className="inline font-semibold">{formatPrice(order.total_amount)}</dd></div>
        <div><dt className="inline text-muted dark:text-muted-night">{tx('Nội dung:')} </dt><dd className="inline font-semibold">{order.order_code}</dd></div>
        <p className="mt-1 text-muted dark:text-muted-night">{tx('Đây là mã mô phỏng, quét bằng ứng dụng thật sẽ không chuyển tiền. Sau khi “quét”, chọn kết quả bên dưới.')}</p>
      </dl>
    </div>
  );
}

export default function Checkout() {
  const { code } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [method, setMethod] = useState('bank_transfer');
  const [busy, setBusy] = useState('');     // '' | 'success' | 'fail' | 'cancel'
  const [payMsg, setPayMsg] = useState('');
  const [gateway, setGateway] = useState({ vnpay: false, simulation: true });
  useEffect(() => { api('/payments/config').then(setGateway).catch(() => {}); }, []);

  const load = () => api(`/orders/${code}`).then(setOrder).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const left = useCountdown(order?.status === 'pending' ? order.seconds_left : undefined);

  const pay = async (outcome) => {
    setBusy(outcome);
    setPayMsg('');
    try {
      await post(`/orders/${code}/pay`, { method, outcome });
      await load();
    } catch (e) {
      if (e.data?.holder_missing) { navigate(`/thong-tin/${code}`, { replace: true }); return; }
      setPayMsg(e.message);
      if (e.status === 410) await load();
    } finally {
      setBusy('');
    }
  };

  // Real payment via VNPay: redirect to VNPay, then VNPay sends the customer back to /thanh-toan/vnpay
  const payVnpay = async () => {
    setBusy('vnpay');
    setPayMsg('');
    try {
      const { url } = await post('/payments/vnpay/create', { order_code: code });
      window.location.assign(url);
    } catch (e) {
      if (e.data?.holder_missing) { navigate(`/thong-tin/${code}`, { replace: true }); return; }
      setPayMsg(e.message);
      if (e.status === 410) await load();
      setBusy('');
    }
  };

  const cancel = async () => {
    setBusy('cancel');
    try {
      await post(`/orders/${code}/cancel`);
      navigate(order.kind === 'resale' ? `/su-kien/${order.event_slug}` : `/su-kien/${order.event_slug}/chon-ghe`, { replace: true });
    } catch (e) {
      setPayMsg(e.message);
      setBusy('');
    }
  };

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/" className="underline">{tx('Về trang chủ')}</Link></p>;
  if (!order) return <VinylLoader label={tx('Đang tải…')} />;

  const pending = order.status === 'pending' && left > 0;
  const expired = order.status === 'expired' || (order.status === 'pending' && left <= 0);
  const backTo = order.kind === 'resale' ? `/su-kien/${order.event_slug}` : `/su-kien/${order.event_slug}/chon-ghe`;

  // Ticket holder info not filled in yet: go back to step 2
  if (pending && !order.holder) return <Navigate to={`/thong-tin/${code}`} replace />;

  if (order.status === 'paid') {
    return (
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#28282a] text-white dark:bg-white dark:text-black"><Icon name="check" className="h-8 w-8" /></span>
          <div>
            <h1 className="font-dot text-5xl leading-none md:text-6xl">{tx('Thanh toán thành công')}</h1>
            <p className="text-sm text-muted dark:text-muted-night">
              {tx('Đơn hàng')} {order.order_code} {tx('· vé đã được phát hành')}{order.holder ? tx(' mang tên {full_name}', { full_name: order.holder.full_name }) : ''}
            </p>
          </div>
        </div>
        <OrderSummary order={order} />
        <p className="text-sm text-muted dark:text-muted-night">{tx('Mã QR vào cổng nằm trong mục Vé của tôi, xem bằng mã PIN.')}</p>
        <div className="flex flex-wrap gap-3">
          <Link to="/ve-cua-toi" className={btnPrimary}>{tx('Xem vé của tôi')}</Link>
          <Link to="/" className={btnOutline}>{tx('Về trang chủ')}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {pending && <Steps current={3} resale={order.kind === 'resale'} />}
      <div>
        <h1 className="font-dot text-5xl leading-none md:text-6xl">{tx('Thanh toán')}</h1>
        <p className="mt-1 text-sm text-muted dark:text-muted-night">{tx('Đơn hàng')} {order.order_code} · {STATUS[expired ? 'expired' : order.status] || order.status}</p>
      </div>

      {expired && (
        <p role="alert" className="rounded-2xl border border-brand/60 bg-brand/5 p-4 text-base">
          {tx('Đã hết thời gian giữ chỗ.')} <Link to={backTo} className="font-semibold underline">{tx('Chọn lại')}</Link>
        </p>
      )}
      {order.status === 'cancelled' && (
        <p className="rounded-2xl border border-black/15 p-4 text-base dark:border-white/10">
          {tx('Đơn hàng đã hủy.')} <Link to={backTo} className="font-semibold underline">{tx('Chọn lại')}</Link>
        </p>
      )}

      <div className="flex flex-col gap-6 lg:flex-row">
        {pending && (
          <div className="flex min-w-0 flex-1 flex-col gap-5">
            <p className="rounded-2xl border border-brand/60 bg-brand/5 p-4 text-base">
              {tx('Chỗ đang được giữ cho bạn, còn')} <b>{formatCountdown(left)}</b>.
            </p>

            <HolderBox holder={order.holder} editTo={`/thong-tin/${code}`} />

            {gateway.vnpay && (
              <section aria-labelledby="vnp" className={`${card} p-6`}>
                <h2 id="vnp" className="text-xl font-bold">{tx('Thanh toán qua VNPay')}</h2>
                <p className="mt-2 text-sm text-muted dark:text-muted-night">
                  {tx('Thẻ ATM nội địa, thẻ quốc tế Visa/Master/JCB hoặc quét mã VNPay-QR bằng ứng dụng ngân hàng. Bạn sẽ được chuyển sang trang bảo mật của VNPay.')}
                </p>
                {payMsg && !gateway.simulation && <p role="alert" className="mt-4 rounded-2xl border border-brand/60 bg-brand/5 px-4 py-3 text-sm">{payMsg}</p>}
                <button type="button" onClick={payVnpay} disabled={!!busy} className={`${btnPrimary} mt-5 disabled:opacity-50`}>
                  {busy === 'vnpay' ? tx('Đang chuyển sang VNPay…') : tx('Thanh toán {v0} với VNPay', { v0: formatPrice(order.total_amount) })}
                </button>
              </section>
            )}

            {gateway.simulation && (
              <>
              <section aria-labelledby="pm" className={`${card} p-6`}>
                <h2 id="pm" className="mb-4 text-xl font-bold">{tx('Phương thức thanh toán')}</h2>
                <div role="group" aria-labelledby="pm" className="grid gap-3 sm:grid-cols-3">
                  {METHODS.map((m) => (
                    <button key={m.code} type="button" aria-pressed={method === m.code} onClick={() => setMethod(m.code)}
                      className={`h-16 rounded-2xl border-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
                        method === m.code ? 'border-current bg-current/5' : 'border-black/15 hover:bg-black/5 dark:border-white/10 dark:hover:bg-white/10'}`}>
                      {m.label}
                    </button>
                  ))}
                </div>
                {method === 'card' ? (
                  <p className="mt-5 rounded-2xl bg-black/[0.04] p-4 text-sm dark:bg-white/5">
                    {tx('Bản demo không nhận thông tin thẻ.')} <b>{tx('Đừng nhập số thẻ thật')}</b> {tx('ở bất kỳ đâu trên trang này.')}
                  </p>
                ) : (
                  <PaymentQr order={order} method={method} />
                )}
              </section>

              <section aria-labelledby="gw" className={`${card} p-6`}>
                <h2 id="gw" className="text-xl font-bold">{tx('Kết quả thanh toán (giả lập)')}</h2>
                {gateway.vnpay && <p className="mt-1 text-sm text-muted dark:text-muted-night">{tx('Dành cho thử nghiệm. Tắt bằng PAYMENT_SIMULATION=off khi chạy thật.')}</p>}
                <p className="mt-2 text-sm text-muted dark:text-muted-night">{tx('Không có tiền thật. Chọn kết quả bạn muốn mô phỏng:')}</p>
                {payMsg && <p role="alert" className="mt-4 rounded-2xl border border-brand/60 bg-brand/5 px-4 py-3 text-sm">{payMsg}</p>}
                <div className="mt-5 flex flex-wrap gap-3">
                  <button type="button" onClick={() => pay('success')} disabled={!!busy} className={`${btnPrimary} disabled:opacity-50`}>
                    {busy === 'success' ? tx('Đang xử lý…') : tx('Mô phỏng thanh toán thành công {v0}', { v0: formatPrice(order.total_amount) })}
                  </button>
                  <button type="button" onClick={() => pay('fail')} disabled={!!busy} className={`${btnOutline} disabled:opacity-50`}>
                    {busy === 'fail' ? tx('Đang xử lý…') : tx('Mô phỏng thanh toán thất bại')}
                  </button>
                </div>
              </section>
              </>
            )}

            <button type="button" onClick={cancel} disabled={!!busy} className={`${btnOutline} self-start disabled:opacity-50`}>
              {busy === 'cancel' ? tx('Đang hủy…') : tx('Hủy giữ chỗ')}
            </button>
          </div>
        )}
        <div className={pending ? 'w-full lg:w-[26rem] lg:shrink-0' : 'mx-auto w-full max-w-3xl'}>
          <OrderSummary order={order} />
        </div>
      </div>
    </div>
  );
}
