import { useState } from 'react';

// Shared UI pieces for the Admin page
export const input = 'h-12 w-full rounded-xl border border-neutral-300 bg-white px-3 text-base focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface';
export const area = 'w-full rounded-xl border border-neutral-300 bg-white p-3 text-base leading-7 focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface';
export const panel = 'rounded-2xl border border-neutral-200 bg-white/80 p-5 dark:border-night-line dark:bg-night-surface/80';

export function Field({ label, hint, children, wide }) {
  return (
    <label className={`flex flex-col gap-1.5 ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted dark:text-muted-night">{hint}</span>}
    </label>
  );
}

// Two-step delete button (the page does not use the browser's confirm dialog)
export function ConfirmDelete({ onConfirm, label = 'Xóa' }) {
  const [ask, setAsk] = useState(false);
  if (!ask) return <button type="button" onClick={() => setAsk(true)} className="text-sm font-semibold text-[#007A33] underline dark:text-brand-soft">{label}</button>;
  return (
    <span className="flex items-center gap-2 text-sm">
      Chắc chắn?
      <button type="button" onClick={() => { setAsk(false); onConfirm(); }} className="font-bold text-[#007A33] underline dark:text-brand-soft">{label}</button>
      <button type="button" onClick={() => setAsk(false)} className="underline">Không</button>
    </span>
  );
}

// Result notice: { kind: 'ok' | 'err', text }
export function Notice({ msg }) {
  if (!msg?.text) return null;
  return (
    <p role={msg.kind === 'err' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-2 text-sm ${msg.kind === 'err' ? 'border-red-500 text-red-700 dark:text-red-300' : 'border-brand'}`}>
      {msg.text}
    </p>
  );
}
