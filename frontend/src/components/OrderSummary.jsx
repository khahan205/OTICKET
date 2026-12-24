import { formatDateTime, formatPrice } from '../format.js';
import { tx } from '../i18n.jsx';

const card = 'rounded-2xl border border-neutral-200 bg-white dark:border-night-line dark:bg-night-surface';

// Order summary: event, each ticket, total. Used on the ticket holder page and the checkout page.
export default function OrderSummary({ order, children }) {
  return (
    <section className={`${card} h-fit p-6 lg:sticky lg:top-24`} aria-label={tx('Tóm tắt đơn hàng')}>
      {order.kind === 'resale' && (
        <span className="mb-2 inline-block rounded-lg bg-neutral-200 px-3 py-1 text-xs font-bold text-ink">{tx('VÉ BÁN LẠI')}</span>
      )}
      <h2 className="text-xl font-bold">{order.event_title}</h2>
      <p className="text-sm text-muted dark:text-muted-night">{order.venue_name} · {formatDateTime(order.starts_at)}</p>
      <ul className="mt-4 divide-y divide-neutral-200 dark:divide-night-line">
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
      <div className="mt-2 flex items-center justify-between border-t border-neutral-200 pt-4 text-xl dark:border-night-line">
        <span>{tx('Tổng cộng')}</span><b>{formatPrice(order.total_amount)}</b>
      </div>
      {children}
    </section>
  );
}
