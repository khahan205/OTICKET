import { Link } from 'react-router-dom';
import { INFO_GROUPS, SITE } from '../site.js';
import Icon from './Icon.jsx';
import Logo from './Logo.jsx';
import { tx } from '../i18n.jsx';

const SOCIAL = [
  { key: 'facebook', label: 'Facebook' },
  { key: 'instagram', label: 'Instagram' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'youtube', label: 'YouTube' },
];
const head = 'mb-3 text-sm font-bold text-ink dark:text-ice';
const link = 'text-sm text-muted hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand dark:text-muted-night dark:hover:text-white';

export default function Footer() {
  const socials = SOCIAL.filter((s) => SITE.social[s.key]);
  return (
    <footer className="mt-10 border-t border-neutral-200 bg-white/60 backdrop-blur dark:border-night-line dark:bg-black/25">
      <div className="mx-auto grid max-w-[88rem] gap-10 px-4 py-12 sm:grid-cols-2 md:px-9 lg:grid-cols-4">
        <div className="flex flex-col gap-5">
          <div>
            <p className={head}>Hotline</p>
            <p className="flex items-center gap-2 text-sm text-muted dark:text-muted-night"><Icon name="phone" className="h-4 w-4" /> {SITE.hotlineHours}</p>
            <p className="mt-1 text-xl font-extrabold text-[#B00818] dark:text-brand-soft">{SITE.hotline}</p>
          </div>
          <div>
            <p className={head}>Email</p>
            <p className="flex items-center gap-2 text-sm text-muted dark:text-muted-night"><Icon name="mail" className="h-4 w-4" /> {SITE.email}</p>
          </div>
          <div>
            <p className={head}>{tx('Văn phòng')}</p>
            <p className="flex items-start gap-2 text-sm text-muted dark:text-muted-night"><Icon name="pin" className="mt-0.5 h-4 w-4 shrink-0" /> {SITE.address}</p>
          </div>
        </div>

        {INFO_GROUPS.map((g) => (
          <nav key={g.title} aria-label={g.title}>
            <p className={head}>{g.title}</p>
            <ul className="flex flex-col gap-2.5">
              {g.pages.map((p) => <li key={p.slug}><Link to={`/trang/${p.slug}`} className={link}>{p.title}</Link></li>)}
            </ul>
          </nav>
        ))}
      </div>

      <div className="border-t border-neutral-200 dark:border-night-line">
        <div className="mx-auto flex max-w-[88rem] flex-col gap-6 px-4 py-8 md:flex-row md:items-center md:justify-between md:px-9">
          <div>
            <Link to="/" aria-label={tx('OTICKET, về trang chủ')} className="text-3xl"><Logo /></Link>
            <p className="mt-2 max-w-md text-sm text-muted dark:text-muted-night">{SITE.tagline}</p>
            <p className="mt-1 text-sm text-muted dark:text-muted-night">© {SITE.since} {SITE.company}{tx('. Thanh toán trên trang là mô phỏng, không trừ tiền thật.')}</p>
          </div>
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <span className="flex items-center gap-1.5 rounded-full border border-neutral-300 px-3 py-1.5 dark:border-night-line"><Icon name="shield" className="h-4 w-4 text-brand" /> {tx('Vé chính chủ')}</span>
              <span className="flex items-center gap-1.5 rounded-full border border-neutral-300 px-3 py-1.5 dark:border-night-line"><Icon name="cube" className="h-4 w-4 text-brand" /> {tx('Xem thử Seatmap 3D')}</span>
              <span className="flex items-center gap-1.5 rounded-full border border-neutral-300 px-3 py-1.5 dark:border-night-line"><Icon name="repeat" className="h-4 w-4 text-brand" /> {tx('Bán lại minh bạch')}</span>
            </div>
            {socials.length > 0 && (
              <div className="flex gap-2">
                {socials.map((s) => (
                  <a key={s.key} href={SITE.social[s.key]} target="_blank" rel="noreferrer" aria-label={s.label}
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-neutral-300 hover:border-brand hover:text-brand dark:border-night-line">
                    <Icon name={s.key} className="h-5 w-5" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </footer>
  );
}
