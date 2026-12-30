import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { btnOutline } from '../components/ui.js';
import { tx } from '../i18n.jsx';

// VNPay sends the customer here after paying (VNP_RETURN_URL). The page sends the result to the server to verify the signature,
// then goes to the order page (showing "Payment successful" or allowing a retry).
export default function VnpayReturn() {
  const navigate = useNavigate();
  const [state, setState] = useState({ kind: 'loading', text: tx('Đang xác nhận kết quả thanh toán…') });
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    api(`/payments/vnpay/return${window.location.search}`)
      .then((r) => {
        if (r.paid) navigate(`/thanh-toan/${r.order_code}`, { replace: true });
        else setState({ kind: 'fail', text: r.message, code: r.order_code });
      })
      .catch((e) => setState({ kind: 'fail', text: e.message }));
  }, [navigate]);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 py-10 text-center">
      <h1 className="font-dot text-5xl leading-none md:text-6xl">{state.kind === 'loading' ? tx('Đang xử lý') : tx('Thanh toán chưa thành công')}</h1>
      <p role={state.kind === 'fail' ? 'alert' : 'status'} className="text-base">{state.text}</p>
      {state.kind === 'fail' && (
        <div className="flex flex-wrap justify-center gap-3">
          {state.code && <Link to={`/thanh-toan/${state.code}`} className={btnOutline}>{tx('Quay lại đơn hàng')}</Link>}
          <Link to="/ve-cua-toi" className={btnOutline}>{tx('Vé của tôi')}</Link>
        </div>
      )}
    </div>
  );
}
