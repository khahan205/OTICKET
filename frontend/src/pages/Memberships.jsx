import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import MembershipCard, { PlanCover } from '../components/MembershipCard.jsx';
import { formatDate } from '../format.js';
import { tx, tmap } from '../i18n.jsx';
import { VinylLoader } from '../components/Concert.jsx';
import { PageHeader, SectionHeader } from '../components/Display.jsx';
import Icon from '../components/Icon.jsx';

const PERKS = tmap([
  { icon: 'timer', title: 'Mua vé sớm', text: 'Vào phòng chờ trước giờ mở bán chính thức, chọn ghế khi còn nhiều chỗ đẹp.' },
  { icon: 'star', title: 'Quyền lợi riêng', text: 'Ưu đãi, quà tặng và hoạt động chỉ dành cho thành viên fan club.' },
  { icon: 'shield', title: 'Thẻ điện tử', text: 'Mã thành viên lưu trong tài khoản, tự áp dụng khi bạn mua vé.' },
]);
const GLOWS = ['glow-a', 'glow-b', 'glow-c'];

// My cards: digital card face + member code + expiry date
export function MyCard({ plan }) {
  const m = plan.mine;
  return (
    <Link to={`/the-thanh-vien/${plan.slug}`} className="glow-hover group relative block overflow-hidden rounded-2xl text-white shadow-lg focus-visible:outline-2 focus-visible:outline-brand">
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
    <div className="sec-counter flex flex-col gap-24">
      <PageHeader kicker="Fan club" title={tx('Thẻ thành viên')} thin={tx('Mua vé sớm hơn')}>
        {tx('Tham gia fan club của nghệ sĩ hoặc ban tổ chức bạn yêu thích để được')} <b className="text-ink dark:text-white">{tx('mua vé sớm')}</b> {tx('trước giờ mở bán chính thức và nhận các quyền lợi riêng.')}
      </PageHeader>

      {mine.length > 0 && (
        <section aria-labelledby="the-cua-toi">
          <SectionHeader id="the-cua-toi" kicker={tx('Của bạn')} title={tx('Thẻ của tôi')} thin={tx('Đang sở hữu')} />
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{mine.map((p) => <li key={p.id}><MyCard plan={p} /></li>)}</ul>
        </section>
      )}

      <section aria-labelledby="tat-ca-the">
        <SectionHeader id="tat-ca-the" kicker={tx('Chọn thẻ')} title={tx('Tất cả thẻ')} thin={tx('Thành viên')} />
        {error && <p role="alert" className="text-sm">{error}</p>}
        {!plans && !error && <VinylLoader label={tx('Đang tải…')} />}
        {plans?.length === 0 && <p className="text-sm text-muted dark:text-muted-night">{tx('Chưa có thẻ thành viên nào.')}</p>}
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{plans?.map((p) => <li key={p.id}><MembershipCard plan={p} /></li>)}</ul>
      </section>

      <section aria-labelledby="quyen-loi-the">
        <SectionHeader id="quyen-loi-the" kicker={tx('Vì sao nên tham gia')} title={tx('Quyền lợi')} thin={tx('Của thành viên')} />
        <ul className="grid gap-6 md:grid-cols-3 md:gap-4">
          {PERKS.map((k, i) => (
            <li key={k.title} className={`glow-wrap ${GLOWS[i]}`}>
              <div className="glow-halo" aria-hidden="true" />
              <div className="glow-card flex h-full min-h-56 flex-col justify-between gap-8 p-7 text-white">
                <div className="flex items-start justify-between">
                  <Icon name={k.icon} className="h-8 w-8 text-white/90 [stroke-width:2.5]" />
                  <span className="outline-num on-dark font-heading text-5xl leading-none" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                </div>
                <div>
                  <h3 className="mb-2 text-xl font-medium tracking-[-0.025em]">{k.title}</h3>
                  <p className="text-sm leading-relaxed text-[#9ca3af]">{k.text}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
