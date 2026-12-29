import { tx, tmap } from '../i18n.jsx';
// Purchase steps: 1 choose seats -> 2 ticket holder info -> 3 payment
const STEPS = tmap(['Chọn chỗ', 'Thông tin người nhận vé', 'Thanh toán']);

export default function Steps({ current, resale = false }) {
  const labels = resale ? [tx('Chọn vé bán lại'), STEPS[1], STEPS[2]] : STEPS;
  return (
    <ol className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" aria-label={tx('Các bước mua vé')}>
      {labels.map((label, i) => {
        const n = i + 1;
        const state = n < current ? 'done' : n === current ? 'now' : 'next';
        return (
          <li key={label} className="flex items-center gap-3" aria-current={state === 'now' ? 'step' : undefined}>
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-bold ${
              state === 'next' ? 'border border-neutral-300 text-muted dark:border-night-line dark:text-muted-night' : 'bg-brand text-white'}`}>
              {n}
            </span>
            <span className={state === 'now' ? 'font-semibold' : 'text-muted dark:text-muted-night'}>{label}</span>
            {n < labels.length && <span className="h-px w-6 bg-neutral-300 dark:bg-night-line" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}
