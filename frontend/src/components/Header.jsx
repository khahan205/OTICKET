import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import Icon from './Icon.jsx';
import { LogoMark } from './Logo.jsx';
import { SEASONS, seasonOf } from './SeasonalEffect.jsx';
import { LANGS, tmap, tx, useLang } from '../i18n.jsx';

// Main sections in the white pill (the member pages live in the account menu)
export const NAV_ITEMS = tmap([
  { to: '/gioi-thieu', label: 'Giới thiệu' },
  { to: '/', label: 'Khám phá' },
  { to: '/luyen-san-ve', label: 'Luyện săn vé' },
  { to: '/the-thanh-vien', label: 'Thẻ thành viên' },
  { to: '/blog', label: 'Blog' },
]);

const PILL_SHADOW = 'shadow-[0_4px_14px_rgb(0_0_0/0.16)]';
const darkPill = `h-12 shrink-0 rounded-full bg-[#28282a] text-[#c8c8c8] ${PILL_SHADOW}`;
const toolBtn = 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white';
// Dropdown cards open to the right of the side menu
const POP = 'left-full top-0 ml-3';
const card = 'pop-in absolute z-50 w-72 rounded-[1.75rem] bg-white p-2 text-[#2e2e2e] shadow-[0_20px_60px_rgb(0_0_0/0.45)]';
const cardRow = 'flex h-11 w-full items-center gap-3 rounded-2xl px-3 text-left text-sm font-medium hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-black';

// Close a dropdown on outside click / Escape
function useDropdown() {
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
  return { open, setOpen, box };
}

export const initials = (name = '') => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const last = words[words.length - 1][0];
  return (words.length > 1 ? words[0][0] + last : last).toUpperCase();
};

// Active nav item (hash links such as /#section count only when that block is open)
function useIsActive() {
  const { pathname, hash } = useLocation();
  return (to) => {
    const [path, frag] = to.split('#');
    if (frag) return pathname === path && hash === `#${frag}`;
    if (path === '/') return pathname === '/';
    return pathname === path || pathname.startsWith(`${path}/`);
  };
}

// Pages that belong to a signed-in member
function memberLinks(user) {
  if (!user) return [];
  return [
    { to: '/ve-cua-toi', label: tx('Vé của tôi'), icon: 'ticket' },
    { to: '/yeu-thich', label: tx('Quan tâm'), icon: 'heart' },
    ...(user.role === 'admin' || user.role === 'staff' ? [{ to: '/soat-ve', label: tx('Soát vé'), icon: 'scan' }] : []),
    ...(user.role === 'admin' ? [{ to: '/quan-tri', label: tx('Quản trị'), icon: 'shield' }] : []),
  ];
}

function useSearch(onDone) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [text, setText] = useState(params.get('q') || '');
  useEffect(() => setText(params.get('q') || ''), [params]);
  const submit = (e) => {
    e.preventDefault();
    navigate(text.trim() ? `/?q=${encodeURIComponent(text.trim())}` : '/');
    onDone?.();
  };
  return { text, setText, submit };
}

function SearchField({ search, autoFocus = false }) {
  return (
    <form onSubmit={search.submit} role="search" className="relative">
      <input aria-label={tx('Tìm nghệ sĩ, sự kiện, địa điểm')} value={search.text} onChange={(e) => search.setText(e.target.value)}
        placeholder={tx('Tìm nghệ sĩ, sự kiện, địa điểm')} autoFocus={autoFocus}
        className="h-12 w-full rounded-full bg-black/5 pl-5 pr-12 text-sm text-[#2e2e2e] outline-none placeholder:text-[#2e2e2e]/50 focus-visible:ring-2 focus-visible:ring-black/40" />
      <button type="submit" aria-label={tx('Tìm kiếm')} className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full bg-[#28282a] text-white">
        <Icon name="search" className="h-4 w-4" />
      </button>
    </form>
  );
}

// Search: an icon in the dark pill opening a white card with the field
function SearchMenu() {
  const { open, setOpen, box } = useDropdown();
  const search = useSearch(() => setOpen(false));
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={tx('Tìm kiếm')} title={tx('Tìm kiếm')} className={toolBtn}>
        <Icon name="search" className="h-5 w-5" />
      </button>
      {open && <div className={`${card} ${POP} w-80 p-3`}><SearchField search={search} autoFocus /></div>}
    </div>
  );
}

function LangSwitch({ light = false }) {
  const { lang, setLang } = useLang();
  return (
    <div role="group" aria-label={tx('Ngôn ngữ')} className={`flex h-9 shrink-0 items-center rounded-full p-0.5 ${light ? 'bg-black/5' : ''}`}>
      {LANGS.map((l) => (
        <button key={l.code} type="button" onClick={() => setLang(l.code)} aria-pressed={lang === l.code} title={l.label}
          className={`h-full rounded-full px-2.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-current ${
            lang === l.code ? (light ? 'bg-[#28282a] text-white' : 'bg-white text-black') : 'opacity-60 hover:opacity-100'}`}>
          {l.short}
        </button>
      ))}
    </div>
  );
}

// Seasonal effect picker (site admin only): automatic (by month), a fixed season, or off. Applies to every visitor.
function SeasonMenu({ mode, season, onChange, className = toolBtn, pop = POP }) {
  const { open, setOpen, box } = useDropdown();
  const now = SEASONS.find((s) => s.key === seasonOf());
  const current = SEASONS.find((s) => s.key === season);
  const options = [
    { key: 'auto', label: tx('Tự động theo mùa ({v0})', { v0: now.label.toLowerCase() }), icon: 'sparkle' },
    ...SEASONS.map((s) => ({ key: s.key, label: `${s.label}: ${s.effect.toLowerCase()}`, icon: s.icon })),
    { key: 'off', label: tx('Tắt hiệu ứng'), icon: 'off' },
  ];
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="true" aria-expanded={open}
        aria-label={tx('Hiệu ứng theo mùa cho toàn trang: {state}', { state: current ? current.effect : tx('đang tắt') })} title={tx('Hiệu ứng theo mùa cho toàn trang')} className={className}>
        <Icon name={current ? current.icon : 'sparkle'} className="h-5 w-5" />
      </button>
      {open && (
        <ul role="menu" aria-label={tx('Hiệu ứng theo mùa')} className={`${card} ${pop}`}>
          <li role="none" className="px-3 pb-2 pt-1 text-xs text-[#2e2e2e]/60">{tx('Áp dụng cho tất cả người xem trang')}</li>
          {options.map((o) => (
            <li key={o.key} role="none">
              <button type="button" role="menuitemradio" aria-checked={mode === o.key} onClick={() => { onChange(o.key); setOpen(false); }}
                className={`${cardRow} ${mode === o.key ? 'bg-black/5 font-semibold' : ''}`}>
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

// Account: dark "Log in" pill for guests; for members a dark round avatar opening their pages and log out
function AccountMenu() {
  const { user, ready, logout } = useAuth();
  const navigate = useNavigate();
  const { open, setOpen, box } = useDropdown();
  if (!ready) return <span className="h-12 w-12" />;
  if (!user) {
    return (
      <Link to="/dang-nhap" className={`${darkPill} inline-flex w-full items-center justify-center px-6 text-[0.9375rem] font-medium transition hover:-translate-y-px hover:bg-[#323234] hover:text-white focus-visible:outline-2 focus-visible:outline-white`}>
        {tx('Đăng nhập')}
      </Link>
    );
  }
  const go = (to) => { setOpen(false); navigate(to); };
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="true" aria-expanded={open}
        aria-label={tx('Tài khoản: {name}', { name: user.full_name })} title={user.full_name}
        className={`${darkPill} flex w-12 items-center justify-center text-sm font-semibold hover:bg-[#323234] hover:text-white focus-visible:outline-2 focus-visible:outline-white`}>
        {initials(user.full_name)}
      </button>
      {open && (
        <div role="menu" className={`${card} ${POP}`}>
          <div className="px-3 pb-2 pt-1">
            <p className="truncate font-semibold">{user.full_name}</p>
            <p className="truncate text-xs text-[#2e2e2e]/60">
              {user.role === 'admin' ? tx('Quản trị viên') : user.role === 'staff' ? tx('Nhân viên soát vé') : user.email}
            </p>
          </div>
          {memberLinks(user).map((l) => (
            <button key={l.to} type="button" role="menuitem" onClick={() => go(l.to)} className={cardRow}>
              <Icon name={l.icon} className="h-5 w-5 shrink-0" /> {l.label}
            </button>
          ))}
          <button type="button" role="menuitem" className={`${cardRow} text-brand`}
            onClick={async () => { setOpen(false); await logout(); navigate('/'); }}>
            <Icon name="logout" className="h-5 w-5 shrink-0" /> {tx('Đăng xuất')}
          </button>
        </div>
      )}
    </div>
  );
}

// Phones / tablets: a round burger that turns into a cross, opening a white card over a blurred backdrop
function MobileMenu({ dark, onToggleTheme, seasonMode, season, onSeason }) {
  const [open, setOpen] = useState(false);
  const { user, ready, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const search = useSearch(() => setOpen(false));
  const isActive = useIsActive();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    const onResize = () => { if (window.innerWidth >= 1024) setOpen(false); };
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = '';
    };
  }, [open]);

  const links = [...NAV_ITEMS, ...memberLinks(user)];
  const bar = 'absolute left-[15px] h-[1.5px] w-[18px] transition duration-300';
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={tx('Mở menu')}
        className={`relative z-50 h-12 w-12 shrink-0 rounded-full transition lg:hidden focus-visible:outline-2 focus-visible:outline-white ${open ? 'bg-white' : 'bg-[#28282a]'}`}>
        <span className={`${bar} top-[17px] ${open ? 'translate-y-[6.25px] rotate-45 bg-black' : 'bg-white'}`} />
        <span className={`${bar} top-[23.25px] ${open ? 'opacity-0' : 'bg-white'}`} />
        <span className={`${bar} top-[29.5px] ${open ? '-translate-y-[6.25px] -rotate-45 bg-black' : 'bg-white'}`} />
      </button>
      {open && (
        <>
          <div className="fade-in fixed inset-0 z-40 bg-black/60 backdrop-blur-md lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
          <div id="mobile-menu" className="pop-in fixed inset-x-3.5 top-24 z-50 flex max-h-[calc(100dvh-7rem)] flex-col gap-3 overflow-y-auto rounded-[1.75rem] bg-white p-5 text-center text-[#2e2e2e] shadow-[0_20px_60px_rgb(0_0_0/0.45)] lg:hidden">
            <nav aria-label={tx('Mục chính')} className="flex flex-col">
              {links.map((l, i) => (
                <Link key={l.to} to={l.to} onClick={() => setOpen(false)} style={{ '--d': `${0.06 * (i + 1)}s` }} aria-current={isActive(l.to) ? 'page' : undefined}
                  className={`reveal block py-3.5 pb-5 text-[1.0625rem] font-medium ${isActive(l.to) ? 'dots-under' : 'opacity-55'}`}>
                  {l.label}
                </Link>
              ))}
            </nav>
            <SearchField search={search} />
            <div className="flex items-center justify-center gap-2">
              <LangSwitch light />
              <button type="button" onClick={onToggleTheme} aria-label={dark ? tx('Chuyển sang giao diện sáng') : tx('Chuyển sang giao diện tối')}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/5">
                <Icon name={dark ? 'sun' : 'moon'} className="h-5 w-5" />
              </button>
              {seasonMode && <SeasonMenu mode={seasonMode} season={season} onChange={onSeason} className="flex h-10 w-10 items-center justify-center rounded-full bg-black/5" pop="bottom-12 right-0" />}
            </div>
            {ready && (user ? (
              <button type="button" onClick={async () => { setOpen(false); await logout(); navigate('/'); }}
                className="flex h-12 w-full items-center justify-center rounded-full bg-[#28282a] text-sm font-medium text-[#c8c8c8]">
                {tx('Đăng xuất')}
              </button>
            ) : (
              <Link to="/dang-nhap" onClick={() => setOpen(false)}
                className="flex h-12 w-full items-center justify-center rounded-full bg-[#28282a] text-sm font-medium text-[#c8c8c8]">
                {tx('Đăng nhập')}
              </Link>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// Small screens: a top bar with the logo and the burger menu.
// Large screens: the same pills stacked in a fixed column on the left (white round logo, white nav pill with the
// three-dot marker, dark pill for tools, account pill). seasonMode is only passed for the site admin.
export default function Header({ dark, onToggleTheme, seasonMode, season, onSeason }) {
  const isActive = useIsActive();
  const logo = (
    <Link to="/" aria-label={tx('OTICKET, về trang chủ')}
      className={`relative z-50 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white transition hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${PILL_SHADOW}`}>
      <LogoMark className="h-8 w-8" />
    </Link>
  );
  return (
    <>
      <header className="slide-down relative z-20 mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 pt-6 lg:hidden">
        {logo}
        <MobileMenu dark={dark} onToggleTheme={onToggleTheme} seasonMode={seasonMode} season={season} onSeason={onSeason} />
      </header>

      <aside className="side-in fixed inset-y-0 left-0 z-30 hidden w-[var(--side)] flex-col items-center gap-4 px-4 py-6 lg:flex">
        {logo}
        <nav aria-label={tx('Mục chính')} className={`flex w-full flex-col items-stretch rounded-[1.75rem] bg-white p-2 ${PILL_SHADOW}`}>
          {NAV_ITEMS.map((item) => (
            <Link key={item.to} to={item.to} aria-current={isActive(item.to) ? 'page' : undefined}
              className={`rounded-full px-3 pb-3.5 pt-2.5 text-center text-[0.9375rem] font-medium tracking-[-0.01em] text-[#2e2e2e] transition-opacity focus-visible:outline-2 focus-visible:outline-black ${
                isActive(item.to) ? 'dots-under' : 'opacity-50 hover:opacity-75'}`}>
              {item.label}
            </Link>
          ))}
        </nav>

        <div className={`${darkPill} flex h-auto w-full flex-wrap items-center justify-center gap-0.5 rounded-[1.75rem] p-1`}>
          <SearchMenu />
          <LangSwitch />
          <button type="button" onClick={onToggleTheme} title={dark ? tx('Giao diện sáng') : tx('Giao diện tối')}
            aria-label={dark ? tx('Chuyển sang giao diện sáng') : tx('Chuyển sang giao diện tối')} className={toolBtn}>
            <Icon name={dark ? 'sun' : 'moon'} className="h-5 w-5" />
          </button>
          {seasonMode && <SeasonMenu mode={seasonMode} season={season} onChange={onSeason} />}
        </div>
        <div className="flex w-full justify-center"><AccountMenu /></div>
      </aside>
    </>
  );
}
