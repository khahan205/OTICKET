import { Link } from 'react-router-dom';
import Logo from './Logo.jsx';
import { fieldClass } from './ui.js';
import { tx } from '../i18n.jsx';

// Shared frame for the login / register pages (no sidebar)
export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="glow-bg flex min-h-screen flex-col items-center px-6 py-12">
      <div className="w-full max-w-md">
        <Link to="/" aria-label={tx('OTICKET, về trang chủ')} className="text-4xl"><Logo /></Link>
        <h1 className="mt-10 text-2xl font-bold">{title}</h1>
        {subtitle && <p className="mt-2 text-base text-muted dark:text-muted-night">{subtitle}</p>}
        <div className="mt-7">{children}</div>
      </div>
    </div>
  );
}

export function Field({ label, hint, ...props }) {
  return (
    <label className="flex flex-col gap-2 text-sm text-muted dark:text-muted-night">
      {label}
      <input className={`${fieldClass} text-ink dark:text-neutral-100`} {...props} />
      {hint && <span className="text-xs">{hint}</span>}
    </label>
  );
}

export function FormError({ message }) {
  if (!message) return null;
  return <p role="alert" className="rounded-xl border border-brand px-4 py-3 text-sm">{message}</p>;
}
