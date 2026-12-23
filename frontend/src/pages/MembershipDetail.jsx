import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api, post } from '../api.js';
import { useAuth } from '../auth.jsx';
import EventCard from '../components/EventCard.jsx';
import Icon from '../components/Icon.jsx';
import { PlanCover } from '../components/MembershipCard.jsx';
import { btnOutline, btnPrimary } from '../components/ui.js';
import { formatDate, formatPrice } from '../format.js';
import { MyCard } from './Memberships.jsx';

const panel = 'rounded-2xl border border-neutral-200 bg-white/80 p-6 dark:border-night-line dark:bg-night-surface/80';
const METHODS = [
  { code: 'card', label: 'Thẻ ngân hàng' },
  { code: 'ewallet', label: 'Ví điện tử' },
  { code: 'bank_transfer', label: 'Chuyển khoản' },
];

export default function MembershipDetail() {
  const { slug } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [method, setMethod] = useState('ewallet');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState({ kind: '', text: '' });

  const load = useCallback(() => api(`/memberships/${slug}`).then(setPlan).catch((e) => setError(e.message)), [slug]);
  useEffect(() => { load(); }, [load, user]);

  const join = async (outcome) => {
    if (!user) { navigate('/dang-nhap', { state: { from: pathname } }); return; }
    setBusy(outcome);
    setMsg({ kind: '', text: '' });
    try {
      const r = await post(`/memberships/${slug}/join`, { method, outcome });
      setMsg({ kind: 'ok', text: `Thanh toán thành công. Thẻ có hạn đến ${formatDate(r.membership.expires_at)}.` });
      await load();
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
    } finally {
      setBusy('');
    }
  };

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/the-thanh-vien" className="underline">Xem các thẻ khác</Link></p>;
  if (!plan) return <p className="text-sm text-muted dark:text-muted-night">Đang tải…</p>;
  const active = plan.mine?.active;

  return (
    <div className="flex flex-col gap-8">
      <Link to="/the-thanh-vien" className="flex items-center gap-1 self-start text-sm font-semibold underline"><Icon name="left" className="h-5 w-5" /> Thẻ thành viên</Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex flex-col gap-6">
          <PlanCover plan={plan} className="aspect-[16/7] w-full rounded-3xl" />
          <div>
            <h1 className="text-3xl font-extrabold" style={{ color: plan.color }}>{plan.name}</h1>
            <p className="mt-1 text-base text-muted dark:text-muted-night">
              {plan.owner_name}{plan.member_count > 0 && ` · ${plan.member_count} thành viên`}
            </p>
            {plan.description && <p className="mt-4 text-base leading-7">{plan.description}</p>}
          </div>
          <section aria-labelledby="quyen-loi" className={panel}>
            <h2 id="quyen-loi" className="mb-4 text-xl font-bold">Quyền lợi thành viên</h2>
            <ul className="flex flex-col gap-3">
              {plan.presale_hours > 0 && (
                <li className="flex items-start gap-3 text-base">
                  <Icon name="ticket" className="mt-0.5 h-6 w-6 shrink-0 text-brand" />
                  <span><b>Mua vé sớm {plan.presale_hours} giờ</b> trước giờ mở bán chính thức cho các sự kiện của {plan.organizer_name || plan.artist_name || plan.owner_name}.</span>
                </li>
              )}
              {plan.benefits.filter((b) => !/mua vé sớm/i.test(b)).map((b) => (
                <li key={b} className="flex items-start gap-3 text-base"><Icon name="check" className="mt-0.5 h-6 w-6 shrink-0 text-brand" /> {b}</li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="flex flex-col gap-5 lg:sticky lg:top-24 lg:self-start">
          {plan.mine && <MyCard plan={plan} />}
          <section aria-labelledby="tham-gia" className={panel}>
            <h2 id="tham-gia" className="text-xl font-bold">{plan.mine ? 'Gia hạn thẻ' : 'Tham gia'}</h2>
            <p className="mt-2 flex items-end justify-between">
              <span className="text-2xl font-extrabold text-[#007A33] dark:text-brand-soft">{formatPrice(plan.price)}</span>
              <span className="font-semibold">{plan.duration_months} tháng</span>
            </p>
            {active && <p className="mt-2 text-sm text-muted dark:text-muted-night">Gia hạn thêm {plan.duration_months} tháng tính từ ngày hết hạn hiện tại.</p>}
            {plan.is_active ? (
              <>
                <div role="group" aria-label="Phương thức thanh toán" className="mt-4 grid grid-cols-3 gap-2">
                  {METHODS.map((m) => (
                    <button key={m.code} type="button" aria-pressed={method === m.code} onClick={() => setMethod(m.code)}
                      className={`h-14 rounded-xl border-2 px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
                        method === m.code ? 'border-brand bg-brand/10' : 'border-neutral-300 dark:border-night-line'}`}>{m.label}</button>
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted dark:text-muted-night">Thanh toán mô phỏng, không trừ tiền thật.</p>
                {msg.text && <p role={msg.kind === 'err' ? 'alert' : 'status'} className={`mt-3 rounded-xl border px-4 py-3 text-sm ${msg.kind === 'err' ? 'border-brand' : 'border-green-500'}`}>{msg.text}</p>}
                <button type="button" onClick={() => join('success')} disabled={!!busy} className={`${btnPrimary} mt-4 w-full disabled:opacity-50`}>
                  {busy === 'success' ? 'Đang xử lý…' : user ? `${plan.mine ? 'Gia hạn' : 'Tham gia ngay'} · ${formatPrice(plan.price)}` : 'Đăng nhập để tham gia'}
                </button>
                {user && (
                  <button type="button" onClick={() => join('fail')} disabled={!!busy} className={`${btnOutline} mt-2 h-11 w-full text-sm disabled:opacity-50`}>
                    Mô phỏng thanh toán thất bại
                  </button>
                )}
              </>
            ) : (
              <p className="mt-3 text-sm text-muted dark:text-muted-night">Thẻ này đã ngừng bán.</p>
            )}
          </section>
        </aside>
      </div>

      {plan.events.length > 0 && (
        <section aria-labelledby="su-kien-the">
          <h2 id="su-kien-the" className="mb-4 text-xl font-bold">Sự kiện {plan.presale_hours > 0 ? 'thành viên được mua vé sớm' : 'liên quan'}</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 lg:grid-cols-4">
            {plan.events.map((e) => <EventCard key={e.id} event={e} compact wide />)}
          </div>
        </section>
      )}
    </div>
  );
}
