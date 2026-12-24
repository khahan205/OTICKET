import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import { LANGS, tmap, tx, useLang } from '../i18n.jsx';

const ITEMS = tmap([
  { to: '/', label: 'Khám phá', icon: 'explore' },
  { to: '/yeu-thich', label: 'Quan tâm', icon: 'heart' },
  { to: '/ve-cua-toi', label: 'Vé của tôi', icon: 'ticket' },
  { to: '/luyen-san-ve', label: 'Luyện săn vé', icon: 'target' },
  { to: '/the-thanh-vien', label: 'Thẻ thành viên', icon: 'star' },
  { to: '/blog', label: 'Blog', icon: 'list' },
]);
const CHECKIN_ITEM = tmap({ to: '/soat-ve', label: 'Soát vé', icon: 'scan' });
const ADMIN_ITEM = tmap({ to: '/quan-tri', label: 'Quản trị', icon: 'shield' });

const initials = (name = '') => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const last = words[words.length - 1][0];
  return (words.length > 1 ? words[0][0] + last : last).toUpperCase();
};

// Account card at the top of the sidebar
function Account({ user, ready, collapsed, onClose }) {
  const hide = collapsed ? 'md:hidden' : '';
  if (!ready) return <div className="mb-3 h-16" />;
  if (!user) {
    return (
      <div className={`mb-3 flex items-center gap-3 rounded-2xl border border-dashed border-neutral-300 p-3 dark:border-night-line ${collapsed ? 'md:justify-center md:border-0 md:p-0' : ''}`}>
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-muted dark:bg-night-surface dark:text-muted-night">
          <Icon name="user" className="h-5 w-5" />
        </span>
        <div className={`min-w-0 text-sm ${hide}`}>
          <p className="font-semibold">{tx('Xin chào!')}</p>
          <p className="text-muted dark:text-muted-night">{tx('Đăng nhập để mua vé')}</p>
        </div>
      </div>
    );
  }
  return (
    <Link to="/ve-cua-toi" onClick={onClose} title={`${user.full_name} · ${user.email}`}
      className={`mb-3 flex items-center gap-3 rounded-xl border border-neutral-200 bg-neutral-100 p-3 transition-colors hover:border-neutral-300
        focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface dark:hover:border-neutral-500
        ${collapsed ? 'md:justify-center md:border-transparent md:bg-transparent md:p-0 md:dark:border-transparent md:dark:bg-transparent' : ''}`}>
      {/* Avatar: initials on a green background, matching the logo */}
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-[#00C853] via-[#00873A] to-[#023D1F] text-sm font-bold text-white ring-2 ring-white/70 dark:ring-white/15">
        {initials(user.full_name)}
      </span>
      <div className={`min-w-0 ${hide}`}>
        <p className="truncate font-semibold">{user.full_name}</p>
        <p className="truncate text-xs text-muted dark:text-muted-night">
          {user.role === 'admin' ? tx('Quản trị viên') : user.role === 'staff' ? tx('Nhân viên soát vé') : user.email}
        </p>
      </div>
    </Link>
  );
}

// Mobile: menu slides in from the left. Desktop: fixed bar that can be collapsed.
export default function Sidebar({ collapsed, drawerOpen, dark, onToggleTheme, onToggleCollapse, onClose }) {
  const { user, ready, logout } = useAuth();
  const { lang, setLang } = useLang();
  const navigate = useNavigate();
  const items = user?.role === 'admin' ? [...ITEMS, CHECKIN_ITEM, ADMIN_ITEM]
    : user?.role === 'staff' ? [...ITEMS, CHECKIN_ITEM] : ITEMS;
  const hide = collapsed ? 'md:hidden' : '';
  const rowBase = `flex h-12 items-center gap-3 rounded-xl px-3 text-base focus-visible:outline-2 focus-visible:outline-brand ${collapsed ? 'md:justify-center md:px-0' : ''}`;

  const signOut = async () => {
    onClose();
    await logout();
    navigate('/');
  };

  return (
    <>
      {drawerOpen && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={onClose} aria-hidden="true" />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-neutral-200 bg-white/95 p-4 backdrop-blur-md transition-all
          md:bg-white/60 dark:border-night-line dark:bg-[#202023]/95 md:dark:bg-[#202023]/70
          ${drawerOpen ? 'translate-x-0' : '-translate-x-full'}
          md:sticky md:top-0 md:h-screen md:translate-x-0 ${collapsed ? 'md:w-[76px] md:px-3' : 'md:w-80'}`}
      >
        <div className="relative mb-6 flex min-h-14 items-center px-1">
          <NavLink to="/" onClick={onClose} aria-label={tx('OTICKET, về trang chủ')} className={`text-[2rem] ${hide}`}><Logo /></NavLink>
          {/* The collapse button sits on the sidebar's right edge so the logo has enough room */}
          <button type="button" onClick={onToggleCollapse}
            className={`absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-neutral-200 bg-white shadow-md
              hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand md:flex dark:border-night-line dark:bg-[#2c2c30] dark:hover:bg-night-surface
              ${collapsed ? 'left-1/2 -translate-x-1/2' : '-right-[2.15rem]'}`}
            aria-label={collapsed ? tx('Mở rộng menu') : tx('Thu gọn menu')}>
            <Icon name={collapsed ? 'right' : 'left'} className="h-5 w-5" />
          </button>
        </div>

        <Account user={user} ready={ready} collapsed={collapsed} onClose={onClose} />

        <nav className="flex flex-col gap-1.5">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'} onClick={onClose} title={item.label}
              className={({ isActive }) =>
                `${rowBase} ${
                  isActive ? 'bg-neutral-100 font-semibold dark:bg-night-surface'
                           : 'text-muted hover:bg-neutral-100 dark:text-muted-night dark:hover:bg-night-surface'}`}>
              <Icon name={item.icon} className="h-6 w-6 shrink-0" />
              <span className={hide}>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="flex-1" />

        {/* Bottom of the sidebar: language and theme, then log in / log out */}
        <div className={`mb-3 flex items-center gap-2 ${collapsed ? 'md:flex-col' : ''}`}>
          <div role="group" aria-label={tx('Ngôn ngữ')}
            className={`flex h-11 flex-1 rounded-xl border border-neutral-200 p-1 dark:border-night-line ${collapsed ? 'md:h-auto md:w-full md:flex-none md:flex-col' : ''}`}>
            {LANGS.map((l) => (
              <button key={l.code} type="button" onClick={() => setLang(l.code)} aria-pressed={lang === l.code} title={l.label}
                className={`flex flex-1 items-center justify-center rounded-lg text-sm font-bold focus-visible:outline-2 focus-visible:outline-brand ${collapsed ? 'md:h-8' : ''} ${
                  lang === l.code ? 'bg-brand text-ink' : 'text-muted hover:bg-neutral-100 dark:text-muted-night dark:hover:bg-night-surface'}`}>
                {l.short}
              </button>
            ))}
          </div>
          <button type="button" onClick={onToggleTheme} title={dark ? tx('Giao diện sáng') : tx('Giao diện tối')}
            aria-label={dark ? tx('Chuyển sang giao diện sáng') : tx('Chuyển sang giao diện tối')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-neutral-200 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:hover:bg-night-surface">
            <Icon name={dark ? 'sun' : 'moon'} className="h-5 w-5" />
          </button>
        </div>

        {ready && (
          <div className="flex flex-col gap-2 border-t border-neutral-200 pt-4 dark:border-night-line">
            {user ? (
              <button type="button" onClick={signOut} title={tx('Đăng xuất')}
                className={`${rowBase} text-muted hover:bg-red-50 hover:text-red-600 dark:text-muted-night dark:hover:bg-red-500/10 dark:hover:text-red-400`}>
                <Icon name="logout" className="h-6 w-6 shrink-0" />
                <span className={hide}>{tx('Đăng xuất')}</span>
              </button>
            ) : (
              <>
                <Link to="/dang-nhap" onClick={onClose} title={tx('Đăng nhập')}
                  className={`${rowBase} justify-center bg-brand font-bold text-ink hover:brightness-110`}>
                  <Icon name="login" className="h-6 w-6 shrink-0" />
                  <span className={hide}>{tx('Đăng nhập')}</span>
                </Link>
                <Link to="/dang-ky" onClick={onClose}
                  className={`text-center text-sm text-muted hover:text-brand dark:text-muted-night ${hide}`}>
                  {tx('Chưa có tài khoản?')} <span className="font-semibold text-brand">{tx('Đăng ký')}</span>
                </Link>
              </>
            )}
          </div>
        )}
      </aside>
    </>
  );
}
