// OTICKET mark: a rounded tile holding a tilted ticket (side notches, perforation, small sparkle).
// onBrand = placed on a red background: dark tile with a red ticket instead of the other way round.
const TICKET = 'M9 11H31A3 3 0 0 1 34 14V16.8A3.2 3.2 0 0 0 34 23.2V26A3 3 0 0 1 31 29H9A3 3 0 0 1 6 26V23.2'
  + 'A3.2 3.2 0 0 0 6 16.8V14A3 3 0 0 1 9 11Z';
const SPARKLE = 'M15.5 15.6Q16.1 19.4 19.9 20Q16.1 20.6 15.5 24.4Q14.9 20.6 11.1 20Q14.9 19.4 15.5 15.6Z';

export function LogoMark({ className = 'h-[1.35em] w-[1.35em]', onBrand = false }) {
  const tile = onBrand ? '#161618' : '#E20A21';
  const ticket = onBrand ? '#E20A21' : '#161618';
  return (
    <svg viewBox="0 0 40 40" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect width="40" height="40" rx="11" fill={tile} />
      <g transform="rotate(-14 20 20)">
        <path d={TICKET} fill={ticket} />
        <path d="M25 13.6V26.4" stroke={tile} strokeWidth="1.5" strokeDasharray="1.7 1.7" strokeLinecap="round" />
        <path d={SPARKLE} fill={tile} />
      </g>
    </svg>
  );
}

// Full logo: mark + bold OTICKET wordmark with a green O
export default function Logo({ className = '', mark = true, onBrand = false }) {
  return (
    <span className={`inline-flex items-center gap-[0.3em] ${className}`}>
      {mark && <LogoMark onBrand={onBrand} />}
      <span className={`font-extrabold leading-none tracking-[-0.03em] ${onBrand ? 'text-ink' : ''}`}>
        <span className={onBrand ? 'text-white' : 'text-[#00A844] dark:text-brand'}>O</span>TICKET
      </span>
    </span>
  );
}
