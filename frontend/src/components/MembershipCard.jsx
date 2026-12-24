import { Link } from 'react-router-dom';
import { formatPrice } from '../format.js';
import Icon from './Icon.jsx';
import Img from './Img.jsx';
import { tx } from '../i18n.jsx';

// Card face: cover image if any, otherwise the card color with the owner's name in large text
export function PlanCover({ plan, className = '' }) {
  if (plan.cover_url) return <Img sources={[plan.cover_url]} seed={plan.slug} alt="" className={className} />;
  return (
    <div aria-hidden="true" className={`relative flex items-end overflow-hidden p-4 ${className}`}
      style={{ background: `linear-gradient(135deg, ${plan.color}, #0c1f15 85%)` }}>
      <span className="absolute -right-6 -top-10 text-[7rem] font-black uppercase leading-none text-white/10">{plan.owner_name.slice(0, 2)}</span>
      <span className="relative line-clamp-2 text-2xl font-black uppercase leading-tight tracking-wide text-white drop-shadow">{plan.owner_name}</span>
    </div>
  );
}

// Membership card in lists (homepage, Memberships page)
export default function MembershipCard({ plan }) {
  const active = plan.mine?.active;
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white/80 dark:border-night-line dark:bg-night-surface/80"
      style={{ borderColor: `${plan.color}55` }}>
      <Link to={`/the-thanh-vien/${plan.slug}`} className="block focus-visible:outline-2 focus-visible:outline-brand" aria-label={tx('Xem thẻ {name}', { name: plan.name })}>
        <PlanCover plan={plan} className="aspect-[16/8] w-full" />
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <Link to={`/the-thanh-vien/${plan.slug}`} className="text-lg font-bold hover:underline" style={{ color: plan.color }}>{plan.name}</Link>
        <p className="text-sm text-muted dark:text-muted-night">{plan.owner_name}</p>
        {plan.presale_hours > 0 && (
          <p className="flex items-center gap-1.5 text-sm font-semibold"><Icon name="ticket" className="h-4 w-4 text-brand" /> {tx('Mua vé sớm')} {plan.presale_hours} {tx('giờ')}</p>
        )}
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <p className="text-lg font-extrabold text-[#007A33] dark:text-brand-soft">{formatPrice(plan.price)}</p>
          <p className="text-sm font-semibold">{plan.duration_months} {tx('tháng')}</p>
        </div>
        <Link to={`/the-thanh-vien/${plan.slug}`}
          className={`flex h-11 items-center justify-center rounded-xl text-sm font-bold focus-visible:outline-2 focus-visible:outline-brand ${
            active ? 'border border-brand text-[#007A33] dark:text-brand-soft' : 'bg-brand text-ink hover:brightness-110'}`}>
          {active ? tx('Đang là thành viên') : 'Tham gia ngay'}
        </Link>
      </div>
    </div>
  );
}
