import { Suspense, lazy, useEffect, useState } from 'react';
import { api, put } from './api.js';
import { Link, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Footer from './components/Footer.jsx';
import Header from './components/Header.jsx';
import Admin from './pages/Admin.jsx';
import { BlogList, BlogPost } from './pages/Blog.jsx';
import Favorites from './pages/Favorites.jsx';
import InfoPage from './pages/InfoPage.jsx';
import MembershipDetail from './pages/MembershipDetail.jsx';
import Memberships from './pages/Memberships.jsx';
import SeasonalEffect, { seasonOf } from './components/SeasonalEffect.jsx';
import Checkout from './pages/Checkout.jsx';
import EventDetail from './pages/EventDetail.jsx';
import HolderInfo from './pages/HolderInfo.jsx';
import Home from './pages/Home.jsx';
import Cover from './pages/Cover.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import SeatSelection from './pages/SeatSelection.jsx';
import Tickets from './pages/Tickets.jsx';
import Practice from './pages/Practice.jsx';
import PracticeRun from './pages/PracticeRun.jsx';
import Checkin from './pages/Checkin.jsx';
import VnpayReturn from './pages/VnpayReturn.jsx';
import { tx, useLang } from './i18n.jsx';
import { VinylLoader } from './components/Concert.jsx';
import useScrollReveal from './lib/useScrollReveal.js';
// The 3D page is heavy (three.js), so it is only loaded when the user opens it
const View3D = lazy(() => import('./pages/View3D.jsx'));
const Concert3D = lazy(() => import('./pages/Concert3D.jsx'));

function ComingSoon({ title }) {
  return (
    <div className="flex flex-col gap-1 py-10">
      <h1 className="font-dot text-5xl leading-none md:text-6xl">{title}</h1>
      <p className="mt-3 text-base text-muted dark:text-muted-night">{tx('Trang bạn tìm không tồn tại hoặc đã được chuyển đi.')}</p>
      <Link to="/" className="mt-4 inline-block text-base underline">{tx('Về trang chủ')}</Link>
    </div>
  );
}

// Page for logged-in users only; guests are redirected to the login page
function RequireAuth({ children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <VinylLoader label={tx('Đang tải…')} />;
  if (!user) return <Navigate to="/dang-nhap" replace state={{ from: location.pathname + location.search }} />;
  return children;
}

export default function App() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const { pathname, search, hash } = useLocation();
  // Cover page: shown once per browser session when someone lands on the homepage; "Buy tickets now" opens the site
  const [entered, setEntered] = useState(() => sessionStorage.getItem('oticket.entered') === '1');
  const enterSite = () => { sessionStorage.setItem('oticket.entered', '1'); setEntered(true); };
  // Arriving on any other page (shared link, refresh) counts as entered: the cover never interrupts browsing
  useEffect(() => { if (!entered && (pathname !== '/' || search || hash)) enterSite(); }, [entered, pathname, search, hash]);
  // Scroll animations everywhere except the task pages, where things must not move around
  const calm = /\/(chon-ghe|thanh-toan|thong-tin|soat-ve|quan-tri)(\/|$)/.test(pathname);
  useScrollReveal(entered && !calm, pathname);
  useLang(); // re-render the whole tree when the language changes
  // Opening another page starts at its top (links with a #hash scroll to their block instead;
  // the browser's Back / Forward keeps the scroll position it remembers)
  const navType = useNavigationType();
  useEffect(() => {
    if (!hash && navType !== 'POP') window.scrollTo(0, 0);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const { user } = useAuth();
  // Seasonal effect, set site-wide by the admin: 'auto' follows the current month, 'off' disables it, or a fixed season
  const [seasonMode, setSeasonMode] = useState('auto');
  useEffect(() => { api('/site-settings').then((s) => setSeasonMode(s.season || 'auto')).catch(() => {}); }, []);
  const changeSeason = async (mode) => {
    const prev = seasonMode;
    setSeasonMode(mode);
    try { await put('/site-settings/season', { season: mode }); } catch { setSeasonMode(prev); }
  };
  const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const season = seasonMode === 'off' ? null : seasonMode === 'auto' ? (reducedMotion ? null : seasonOf()) : seasonMode;

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
  };

  // 3D preview: full screen, without sidebar and header
  if (/^\/su-kien\/[^/]+\/(xem-thu|concert-3d)$/.test(pathname)) {
    return (
      <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-black text-white">{tx('Đang tải cảnh 3D…')}</div>}>
        <Routes>
          <Route path="/su-kien/:key/xem-thu" element={<View3D />} />
          <Route path="/su-kien/:key/concert-3d" element={<Concert3D />} />
        </Routes>
      </Suspense>
    );
  }
  if (!entered && pathname === '/' && !search && !hash) return <Cover onEnter={enterSite} />;
  // Login / register are shown on their own, without sidebar and header
  if (pathname === '/dang-nhap') return <Login />;
  if (pathname === '/dang-ky') return <Register />;

  return (
    <div className="site min-h-screen">
      <div className="min-w-0">
        <Header dark={dark} onToggleTheme={toggleTheme}
          seasonMode={user?.role === 'admin' ? seasonMode : null} season={season} onSeason={changeSeason} />
        <main className="mx-auto max-w-[88rem] px-4 pb-12 pt-6 md:px-9">
          <div key={pathname} className="page-in">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/su-kien/:key" element={<EventDetail />} />
            <Route path="/su-kien/:key/chon-ghe" element={<RequireAuth><SeatSelection /></RequireAuth>} />
            <Route path="/thong-tin/:code" element={<RequireAuth><HolderInfo /></RequireAuth>} />
            <Route path="/thanh-toan/vnpay" element={<RequireAuth><VnpayReturn /></RequireAuth>} />
            <Route path="/thanh-toan/:code" element={<RequireAuth><Checkout /></RequireAuth>} />
            <Route path="/soat-ve" element={<RequireAuth><Checkin /></RequireAuth>} />
            <Route path="/yeu-thich" element={<RequireAuth><Favorites /></RequireAuth>} />
            <Route path="/the-thanh-vien" element={<Memberships />} />
            <Route path="/the-thanh-vien/:slug" element={<MembershipDetail />} />
            <Route path="/blog" element={<BlogList />} />
            <Route path="/blog/:slug" element={<BlogPost />} />
            <Route path="/quan-tri" element={<RequireAuth><Admin /></RequireAuth>} />
            <Route path="/ve-cua-toi" element={<RequireAuth><Tickets /></RequireAuth>} />
            <Route path="/luyen-san-ve" element={<Practice />} />
            <Route path="/luyen-san-ve/:key" element={<PracticeRun />} />
            <Route path="/trang/:slug" element={<InfoPage />} />
            <Route path="/gioi-thieu" element={<Home about />} />
            <Route path="*" element={<ComingSoon title={tx('Không tìm thấy trang')} />} />
          </Routes>
          </div>
        </main>
        <Footer />
      </div>
      {/* Reading progress along the top edge */}
      <div className="scroll-progress pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5 bg-linear-to-r from-brand via-brand-soft to-white" aria-hidden="true" />
      {/* Film grain over everything (decorative) */}
      <div className="grain pointer-events-none fixed inset-0 z-[14]" aria-hidden="true" />
      <SeasonalEffect season={season} />
    </div>
  );
}
