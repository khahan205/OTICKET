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
    <div className="glow-hover group flex h-full flex-col rounded-2xl border border-neutral-200 bg-white p-2.5 dark:border-night-line dark:bg-night-surface">
      <Link to={`/the-thanh-vien/${plan.slug}`} className="block overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-brand" aria-label={tx('Xem thẻ {name}', { name: plan.name })}>
        <PlanCover plan={plan} className="aspect-[16/8] w-full transition-transform duration-500 group-hover:scale-105" />
      </Link>
      <div className="flex flex-1 flex-col gap-2 px-1.5 pb-1.5 pt-4">
        <Link to={`/the-thanh-vien/${plan.slug}`} className="text-lg font-semibold hover:underline">{plan.name}</Link>
        <p className="text-sm text-muted dark:text-muted-night">{plan.owner_name}</p>
        {plan.presale_hours > 0 && (
          <p className="flex items-center gap-1.5 text-sm font-semibold"><Icon name="ticket" className="h-4 w-4 text-brand" /> {tx('Mua vé sớm')} {plan.presale_hours} {tx('giờ')}</p>
        )}
        <div className="mt-auto flex items-end justify-between gap-2 pt-2">
          <p className="text-lg font-extrabold text-[#B00818] dark:text-brand-soft">{formatPrice(plan.price)}</p>
          <p className="text-sm font-semibold">{plan.duration_months} {tx('tháng')}</p>
        </div>
        <Link to={`/the-thanh-vien/${plan.slug}`}
          className={`mt-1 flex h-11 items-center justify-center rounded-full text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-brand ${
            active ? 'border-[1.5px] border-current/50' : 'bg-[#28282a] text-white hover:bg-black dark:bg-white dark:text-black dark:shadow-[0_0_18px_rgb(255_255_255/0.25)] dark:hover:bg-white'}`}>
          {active ? tx('Đang là thành viên') : tx('Tham gia ngay')}
        </Link>
      </div>
    </div>
  );
}
