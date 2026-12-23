import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';

// Buttons on the header's green background: black border and text (Spotify-like)
const headerBtn =
  'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-black/25 text-ink ' +
  'hover:bg-black/10 focus-visible:outline-2 focus-visible:outline-ink';

export default function Header({ dark, collapsed, onMenu, onToggleTheme }) {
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
      <button type="button" onClick={onMenu} aria-label="Mở menu" className={`${headerBtn} md:hidden`}>
        <Icon name="menu" />
      </button>
      {/* Mobile always shows the logo; desktop only when the sidebar is collapsed */}
      <Link to="/" className={`shrink-0 text-[1.75rem] focus-visible:outline-2 focus-visible:outline-ink ${collapsed ? 'md:mr-4' : 'md:hidden'}`}
        aria-label="OTICKET, về trang chủ"><Logo onBrand /></Link>

      <form onSubmit={submit} role="search" className="relative hidden max-w-xl flex-1 md:block">
        <Icon name="search" className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-neutral-500" />
        <input
          aria-label="Tìm nghệ sĩ, sự kiện, địa điểm"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Tìm nghệ sĩ, sự kiện, địa điểm…"
          className="h-12 w-full rounded-full bg-white pl-13 pr-4 text-base text-ink outline-none placeholder:text-neutral-500 focus-visible:ring-2 focus-visible:ring-ink/40"
        />
      </form>

      <div className="flex-1" />

      <button type="button" onClick={onToggleTheme} className={headerBtn}
        aria-label={dark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}>
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
    </header>
  );
}
