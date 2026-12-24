import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import MembershipCard, { PlanCover } from '../components/MembershipCard.jsx';
import { formatDate } from '../format.js';
import { tx } from '../i18n.jsx';

// My cards: digital card face + member code + expiry date
export function MyCard({ plan }) {
  const m = plan.mine;
  return (
    <Link to={`/the-thanh-vien/${plan.slug}`} className="group relative block overflow-hidden rounded-2xl text-white shadow-lg focus-visible:outline-2 focus-visible:outline-brand">
      <PlanCover plan={plan} className="aspect-[16/9] w-full" />
      <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-b from-black/10 to-black/70 p-4">
        <span className="self-end rounded-full bg-black/40 px-3 py-1 text-xs font-bold">{m.active ? tx('CÒN HẠN') : tx('HẾT HẠN')}</span>
        <div>
          <p className="text-lg font-bold">{plan.name}</p>
          <p className="font-mono text-base tracking-[0.25em]">{m.member_code}</p>
          <p className="text-xs text-white/80">{m.active ? tx('Hết hạn') : tx('Đã hết hạn')} {formatDate(m.expires_at)}</p>
        </div>
      </div>
    </Link>
  );
}

export default function Memberships() {
  const { user } = useAuth();
  const [plans, setPlans] = useState(null);
  const [mine, setMine] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/memberships').then(setPlans).catch((e) => setError(e.message));
    if (user) api('/me/memberships').then(setMine).catch(() => {});
  }, [user]);

  return (
    <div className="flex flex-col gap-10">
      <header className="glow-bg relative overflow-hidden rounded-3xl bg-ink p-8 text-white md:p-10">
        <h1 className="text-3xl font-extrabold md:text-4xl">{tx('Thẻ thành viên')}</h1>
        <p className="mt-3 max-w-2xl text-lg text-neutral-300">
          {tx('Tham gia fan club của nghệ sĩ hoặc ban tổ chức bạn yêu thích để được')} <b className="text-white">{tx('mua vé sớm')}</b> {tx('trước giờ mở bán chính thức và nhận các quyền lợi riêng.')}
        </p>
      </header>

      {mine.length > 0 && (
        <section aria-labelledby="the-cua-toi">
          <h2 id="the-cua-toi" className="mb-4 text-xl font-bold">{tx('Thẻ của tôi')}</h2>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{mine.map((p) => <MyCard key={p.id} plan={p} />)}</div>
        </section>
      )}

      <section aria-labelledby="tat-ca-the">
        <h2 id="tat-ca-the" className="mb-4 text-xl font-bold">{tx('Tất cả thẻ thành viên')}</h2>
        {error && <p role="alert" className="text-sm">{error}</p>}
        {!plans && !error && <p className="text-sm text-muted dark:text-muted-night">{tx('Đang tải…')}</p>}
        {plans?.length === 0 && <p className="text-sm text-muted dark:text-muted-night">{tx('Chưa có thẻ thành viên nào.')}</p>}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{plans?.map((p) => <MembershipCard key={p.id} plan={p} />)}</div>
      </section>
    </div>
  );
}
