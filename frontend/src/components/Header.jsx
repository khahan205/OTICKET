import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import { SEASONS, seasonOf } from './SeasonalEffect.jsx';
import { tx } from '../i18n.jsx';

// Buttons on the header's green background: black border and text (Spotify-like)
const headerBtn =
  'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-black/25 text-ink ' +
  'hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-ink';

// Seasonal effect picker (site admin only): automatic (by month), a fixed season, or off. Applies to every visitor.
function SeasonMenu({ mode, season, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const now = SEASONS.find((s) => s.key === seasonOf());
  const current = SEASONS.find((s) => s.key === season);
  const options = [
    { key: 'auto', label: tx('Tự động theo mùa ({v0})', { v0: now.label.toLowerCase() }), icon: 'sparkle' },
    ...SEASONS.map((s) => ({ key: s.key, label: `${s.label}: ${s.effect.toLowerCase()}`, icon: s.icon })),
    { key: 'off', label: tx('Tắt hiệu ứng'), icon: 'off' },
  ];
  const choose = (key) => { onChange(key); setOpen(false); };
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="true" aria-expanded={open}
        aria-label={tx('Hiệu ứng theo mùa cho toàn trang: {state}', { state: current ? current.effect : tx('đang tắt') })} title={tx('Hiệu ứng theo mùa cho toàn trang')} className={headerBtn}>
        <Icon name={current ? current.icon : 'sparkle'} />
      </button>
      {open && (
        <ul role="menu" aria-label={tx('Hiệu ứng theo mùa')}
          className="absolute right-0 top-14 z-50 w-72 rounded-2xl border border-neutral-200 bg-white p-2 text-ink shadow-xl dark:border-night-line dark:bg-[#2c2c30] dark:text-white">
          <li role="none" className="px-3 pb-2 pt-1 text-xs text-muted dark:text-muted-night">{tx('Áp dụng cho tất cả người xem trang')}</li>
          {options.map((o) => (
            <li key={o.key} role="none">
              <button type="button" role="menuitemradio" aria-checked={mode === o.key} onClick={() => choose(o.key)}
                className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-brand ${
                  mode === o.key ? 'bg-brand/15 font-semibold' : 'hover:bg-neutral-100 dark:hover:bg-night-surface'}`}>
                <Icon name={o.icon} className="h-5 w-5 shrink-0" />
                <span className="flex-1">{o.label}</span>
                {mode === o.key && <span aria-hidden="true">✓</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// seasonMode is only passed for the site admin; everyone else does not get the seasonal effect picker.
export default function Header({ collapsed, onMenu, seasonMode, season, onSeason }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [text, setText] = useState(params.get('q') || '');
  useEffect(() => setText(params.get('q') || ''), [params]);

  const submit = (e) => {
    e.preventDefault();
    navigate(text.trim() ? `/?q=${encodeURIComponent(text.trim())}` : '/');
  };

  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 bg-brand px-4 py-3 text-ink shadow-[0_2px_22px_rgb(57_255_122/0.35)] md:px-9">
      <button type="button" onClick={onMenu} aria-label={tx('Mở menu')} className={`${headerBtn} md:hidden`}>
        <Icon name="menu" />
      </button>
      {/* Mobile always shows the logo; desktop only when the sidebar is collapsed */}
      <Link to="/" className={`shrink-0 text-[1.75rem] focus-visible:outline-2 focus-visible:outline-ink ${collapsed ? 'md:mr-4' : 'md:hidden'}`}
        aria-label={tx('OTICKET, về trang chủ')}><Logo onBrand /></Link>

      <form onSubmit={submit} role="search" className="relative hidden max-w-xl flex-1 md:block">
        <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-neutral-500" />
        <input
          aria-label={tx('Tìm nghệ sĩ, sự kiện, địa điểm')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={tx('Tìm nghệ sĩ, sự kiện, địa điểm…')}
          className="h-12 w-full rounded-full bg-white pl-13 pr-4 text-base text-ink outline-none placeholder:text-neutral-500 focus-visible:ring-2 focus-visible:ring-ink/40"
        />
      </form>

      <div className="flex-1" />

      {seasonMode && <SeasonMenu mode={seasonMode} season={season} onChange={onSeason} />}
    </header>
  );
}
