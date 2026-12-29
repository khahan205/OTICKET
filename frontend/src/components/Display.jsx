import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { tx } from '../i18n.jsx';

// Headline in the dotted display face: a small muted kicker, a bright line and a dimmer line under it.
// e.g. kicker "Concert", bold "Sự kiện", thin "Xu hướng".
export function DisplayTitle({ id, kicker, bold, thin, as: Tag = 'h2', size = 'md', align = 'left', className = '' }) {
  const sizes = {
    sm: 'text-5xl md:text-6xl',
    md: 'text-5xl md:text-7xl',
    lg: 'text-6xl md:text-8xl',
    xl: 'text-6xl sm:text-7xl lg:text-8xl xl:text-[7rem]',
  };
  return (
    <div className={`${align === 'center' ? 'text-center' : ''} ${className}`}>
      {kicker && <p className="mb-2 text-sm font-medium text-muted dark:text-muted-night">{kicker}</p>}
      <Tag id={id} className={`font-dot leading-[0.95] ${sizes[size]}`}>
        {bold && <span className="dt-line block">{bold}</span>}
        {thin && <span className="dt-line block text-current/55">{thin}</span>}
      </Tag>
    </div>
  );
}

// Split an event title into a heavy part and a thin part, so it reads like a poster headline.
// "PHÙNG KHÁNH LINH – GIỮA MỘT VẠN TOUR" -> ["PHÙNG KHÁNH LINH", "GIỮA MỘT VẠN TOUR"]
export function splitTitle(title = '') {
  title = title.replace(/^\s*\[[^\]]*\]\s*/, ''); // drop tags like "[CONCERT]": the kicker already says what it is
  const m = title.match(/^(.+?)\s+[–—-]\s+(.+)$/) || title.match(/^(.+?):\s+(.+)$/);
  if (m) return [m[1], m[2]];
  const words = title.split(' ');
  if (words.length >= 4) {
    const cut = Math.ceil(words.length / 2);
    return [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
  }
  return [title, ''];
}

// Pills: solid = white with a soft glow (the main call to action), otherwise a dark pill with a thin light border
const pillBase = 'inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-full px-7 text-[0.9375rem] font-semibold transition duration-300 ' +
  'hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
export const pillOutline = `${pillBase} shine border border-white/40 bg-[#28282a] text-[#c4c2c3] hover:border-white/70 hover:text-white`;
export const pillSolid = `${pillBase} shine glow-cta bg-white text-black [--shine:rgb(0_0_0/0.12)] hover:scale-[1.02]`;
export function ArrowPill({ to, href, solid = false, children, className = '', ...rest }) {
  const cls = `${solid ? pillSolid : pillOutline} ${className}`;
  if (href) return <a href={href} className={cls} {...rest}>{children}</a>;
  if (to) return <Link to={to} className={cls} {...rest}>{children}</Link>;
  return <button type="button" className={cls} {...rest}>{children}</button>;
}

// Opening of a list page without a photo banner: dotted headline on the left, a short intro on the right
export function PageHeader({ id, kicker, title, thin, children }) {
  return (
    <header className="flex flex-col gap-6 pt-4 md:flex-row md:items-end md:justify-between md:gap-12">
      <DisplayTitle as="h1" id={id} kicker={kicker} bold={title} thin={thin} size="lg" className="reveal" />
      {children && (
        <div className="reveal max-w-md text-base leading-7 text-muted dark:text-muted-night md:pb-2 md:text-right" style={{ '--d': '0.15s' }}>{children}</div>
      )}
    </header>
  );
}

// Filter chip: dark when on (white in dark mode), outlined otherwise
export const chip = (on) => `h-10 shrink-0 rounded-full px-5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-brand ${
  on ? 'bg-[#28282a] text-white dark:bg-white dark:text-black dark:shadow-[0_0_18px_rgb(255_255_255/0.25)]'
    : 'border border-black/15 bg-white text-[#2e2e2e] hover:border-black/40 dark:border-white/25 dark:bg-[#28282a] dark:text-[#c4c2c3] dark:hover:text-white'}`;

// Right-aligned label / value pairs with a rule running off to the right edge (Venue —— / Date ——)
export function InfoLines({ items, className = '' }) {
  return (
    <dl className={`flex flex-col gap-5 ${className}`}>
      {items.filter((i) => i.value).map((i) => (
        <div key={i.label} className="flex items-center gap-5">
          <div className="min-w-0 flex-1 text-right">
            <dt className="font-heading text-xl font-bold">{i.label}</dt>
            <dd className="text-base opacity-85">{i.value}</dd>
          </div>
          <span className="h-0.5 w-16 shrink-0 bg-current sm:w-24" aria-hidden="true" />
        </div>
      ))}
    </dl>
  );
}

// Stat in the hero style: big dotted value with a small muted caption
export function StatLine({ value, title, sub, className = '' }) {
  return (
    <div className={`flex items-center gap-5 ${className}`}>
      <span className="shrink-0 font-dot text-6xl leading-none md:text-7xl">{value}</span>
      <span className="min-w-0">
        <span className="block text-lg font-medium leading-tight">{title}</span>
        {sub && <span className="block text-sm text-muted dark:text-muted-night">{sub}</span>}
      </span>
    </div>
  );
}

// Section jumps in a white pill (like the top bar); the three-dot marker follows the section on screen
export function SectionTabs({ items, className = '' }) {
  const [active, setActive] = useState(items[0]?.id);
  useEffect(() => {
    const els = items.map((i) => document.getElementById(i.id)).filter(Boolean);
    if (!els.length) return undefined;
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (seen) setActive(seen.target.id);
    }, { rootMargin: '-35% 0px -55% 0px' });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);
  return (
    <nav aria-label={tx('Mục lục')} className={`flex justify-center ${className}`}>
      <ul className="flex h-12 w-full max-w-xl items-center justify-around rounded-full bg-white px-2 shadow-[0_4px_14px_rgb(0_0_0/0.25)]">
        {items.map((i) => (
          <li key={i.id}>
            <a href={`#${i.id}`} aria-current={active === i.id ? 'true' : undefined}
              className={`block whitespace-nowrap px-2.5 py-1.5 text-[0.9375rem] font-medium text-[#2e2e2e] transition-opacity focus-visible:outline-2 focus-visible:outline-black ${
                active === i.id ? 'dots-under' : 'opacity-50 hover:opacity-75'}`}>
              {i.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Section header: poster headline on the left, then an optional button, a rule running across and a big
// outlined section number (counted with CSS, so hidden sections never leave gaps). The rule draws itself
// and the number rises in when the block scrolls into view.
export function SectionHeader({ id, kicker, title, thin, more, action, className = 'mb-8' }) {
  return (
    <div className={`sec-head flex flex-wrap items-end gap-x-6 gap-y-4 ${className}`}>
      <DisplayTitle id={id} kicker={kicker} bold={title} thin={thin} size="sm" className="max-w-full" />
      <div className="flex min-w-[14rem] flex-1 items-center gap-4 pb-1">
        {more && (
          <Link to={more} className="inline-flex h-11 shrink-0 items-center rounded-md border-[1.5px] border-current/70 px-4 text-sm font-medium transition hover:bg-ink hover:text-white focus-visible:outline-2 focus-visible:outline-brand dark:hover:bg-white dark:hover:text-black">
            {tx('Xem tất cả')}<span className="sr-only"> {title}</span>
          </Link>
        )}
        {action}
        <span className="sec-line h-[1.5px] min-w-10 flex-1 bg-current/60" aria-hidden="true" />
        <span className="sec-count shrink-0 font-heading text-7xl font-normal tracking-[-0.02em] md:text-8xl" aria-hidden="true" />
      </div>
    </div>
  );
}
