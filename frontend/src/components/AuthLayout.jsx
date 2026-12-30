import { Link } from 'react-router-dom';
import { LogoMark } from './Logo.jsx';
import { fieldClass } from './ui.js';
import { COVER_IMAGE } from '../format.js';
import { tx } from '../i18n.jsx';

// Shared frame for the login / register pages: the cover photo under a grey wash, a dotted headline
// and the form in a dark glass card (same look as the cover page and the main site)
export default function AuthLayout({ title, subtitle, children }) {
  return (
    <div className="site relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-black px-5 py-12 text-white">
      <div className="absolute inset-0" aria-hidden="true">
        <img src={COVER_IMAGE} alt="" className="h-full w-full object-cover opacity-60" />
        <div className="absolute inset-0 bg-[#2a2a2e]/70" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_55%_at_50%_50%,rgb(0_0_0/0.55),transparent)]" />
      </div>
      <div className="relative w-full max-w-md">
        <Link to="/" aria-label={tx('OTICKET, về trang chủ')}
          className="reveal mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-white shadow-[0_4px_14px_rgb(0_0_0/0.3)] transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
          <LogoMark className="h-9 w-9" />
        </Link>
        <h1 className="reveal font-dot mt-6 text-center text-6xl leading-none" style={{ '--d': '0.08s' }}>{title}</h1>
        {subtitle && <p className="reveal mt-3 text-center text-base text-white/65" style={{ '--d': '0.16s' }}>{subtitle}</p>}
        <div className="reveal mt-8 rounded-[1.75rem] border border-white/15 bg-[#1c1c1f]/80 p-6 backdrop-blur-md sm:p-8 dark" style={{ '--d': '0.24s' }}>
          {children}
        </div>
      </div>
    </div>
  );
}

export function Field({ label, hint, ...props }) {
  return (
    <label className="flex flex-col gap-2 text-sm text-white/70">
      {label}
      <input className={`${fieldClass} text-ice`} {...props} />
      {hint && <span className="text-xs">{hint}</span>}
    </label>
  );
}

export function FormError({ message }) {
  if (!message) return null;
  return <p role="alert" className="rounded-2xl border border-brand/70 bg-brand/10 px-4 py-3 text-sm">{message}</p>;
}
