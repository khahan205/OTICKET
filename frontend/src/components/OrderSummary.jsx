import { formatDateTime, formatPrice } from '../format.js';
import { tx } from '../i18n.jsx';

const card = 'rounded-[1.75rem] border border-black/10 bg-white dark:border-white/10 dark:bg-[#1c1c1f]';

// Order summary: event, each ticket, total. Used on the ticket holder page and the checkout page.
export default function OrderSummary({ order, children }) {
  return (
    <section className={`${card} h-fit p-6 lg:sticky lg:top-24`} aria-label={tx('Tóm tắt đơn hàng')}>
      {order.kind === 'resale' && (
        <span className="mb-2 inline-block rounded-full bg-black/10 px-3 py-1 text-xs font-bold dark:bg-white/10">{tx('VÉ BÁN LẠI')}</span>
      )}
      <h2 className="text-xl font-bold">{order.event_title}</h2>
      <p className="text-sm text-muted dark:text-muted-night">{order.venue_name} · {formatDateTime(order.starts_at)}</p>
      <ul className="mt-4 divide-y divide-black/10 dark:divide-white/10">
        {order.items.map((i) => (
          <li key={i.seat_id} className="flex items-center justify-between gap-4 py-3">
            <div>
              <p className="text-base font-bold">{i.seat_label}</p>
              <p className="text-sm text-muted dark:text-muted-night">{i.zone_name} · {i.tier_name}</p>
            </div>
            <b>{formatPrice(i.unit_price)}</b>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between border-t border-black/10 pt-4 text-xl dark:border-white/10">
        <span>{tx('Tổng cộng')}</span><b>{formatPrice(order.total_amount)}</b>
      </div>
      {children}
    </section>
  );
}
