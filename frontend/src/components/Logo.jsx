import { useId } from 'react';

const STAR = 'M35.18 4.73L36.27 12.06L43.44 13.90L36.81 17.20L37.27 24.59L32.09 19.30L25.20 22.03L28.62 15.46L23.91 9.75L31.21 10.98z';
// 4-point sparkle, center (cx, cy), radius r
const twinkle = (cx, cy, r) =>
  `M${cx} ${cy - r}Q${cx + r * 0.18} ${cy - r * 0.18} ${cx + r} ${cy}Q${cx + r * 0.18} ${cy + r * 0.18} ${cx} ${cy + r}` +
  `Q${cx - r * 0.18} ${cy + r * 0.18} ${cx - r} ${cy}Q${cx - r * 0.18} ${cy - r * 0.18} ${cx} ${cy - r}z`;

// OTICKET mark: a neon green shooting star rising up, a neon green trail, twinkling sparkles.
export function LogoMark({ className = '-my-[0.3em] h-[2.4em] w-[2.4em]' }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" className={`logo-mark shrink-0 overflow-visible ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-tail`} x1="34" y1="14" x2="4" y2="44" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#86EFAC" />
          <stop offset=".3" stopColor="#00C853" stopOpacity=".9" />
          <stop offset=".7" stopColor="#065F46" stopOpacity=".5" />
          <stop offset="1" stopColor="#022C22" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-trail`} x1="30" y1="10" x2="6" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#39FF7A" />
          <stop offset="1" stopColor="#065F46" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}-star`} x1="26" y1="5" x2="40" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset=".45" stopColor="#BBF7D0" />
          <stop offset="1" stopColor="#00A844" />
        </linearGradient>
        <radialGradient id={`${id}-glow`} cx="33" cy="15" r="16" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#39FF7A" stopOpacity=".75" />
          <stop offset=".5" stopColor="#00C853" stopOpacity=".25" />
          <stop offset="1" stopColor="#065F46" stopOpacity="0" />
        </radialGradient>
        <filter id={`${id}-blur`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.2" />
        </filter>
      </defs>

      {/* Glow around the star (breathing) */}
      <circle className="logo-glow" cx="33" cy="15" r="16" fill={`url(#${id}-glow)`} />
      {/* Main tail */}
      <path d="M28.5 11.5Q15 24 3.5 44.5Q21 33 37.5 19.5Z" fill={`url(#${id}-tail)`} />
      {/* Two thin streaks on the sides */}
      <path d="M24 7.5Q15 13 8.5 21" fill="none" stroke={`url(#${id}-trail)`} strokeWidth="1.6" strokeLinecap="round" />
      <path d="M41 27Q34.5 35.5 26.5 40" fill="none" stroke={`url(#${id}-trail)`} strokeWidth="1.6" strokeLinecap="round" />
      {/* Soft halo behind the star */}
      <path d={STAR} fill="#86EFAC" filter={`url(#${id}-blur)`} opacity=".9" />
      {/* The star */}
      <path d={STAR} fill={`url(#${id}-star)`} stroke="#04542A" strokeWidth="1.2" strokeLinejoin="round" />
      {/* Diagonal flare on the star */}
      <path className="logo-flare" d={twinkle(33, 15, 7)} fill="#fff" opacity=".85" />

      {/* Sparkles twinkling out of sync */}
      <path className="logo-twinkle" style={{ animationDelay: '0s' }} d={twinkle(12, 9, 3.4)} fill="#BBF7D0" />
      <path className="logo-twinkle" style={{ animationDelay: '.7s' }} d={twinkle(44, 33, 2.6)} fill="#86EFAC" />
      <path className="logo-twinkle" style={{ animationDelay: '1.3s' }} d={twinkle(20, 41, 2.2)} fill="#DCFCE7" />
      <path className="logo-twinkle" style={{ animationDelay: '.35s' }} d={twinkle(44, 4, 1.8)} fill="#fff" />
      <circle className="logo-twinkle" style={{ animationDelay: '1s' }} cx="7" cy="30" r="1" fill="#39FF7A" />
      <circle className="logo-twinkle" style={{ animationDelay: '1.6s' }} cx="25" cy="27" r=".8" fill="#BBF7D0" />
    </svg>
  );
}

// Artistic "O": a neon green vinyl record with grooves, a glare, a center label with a star,
// and a sparkle orbiting the rim. The label spins slowly as if playing music.
function LetterO({ onBrand }) {
  const id = useId().replace(/:/g, '');
  const disc = onBrand ? '#FFFFFF' : `url(#${id}-disc)`;
  const groove = onBrand ? '#00873A' : '#02200F';
  const label = onBrand ? '#121212' : `url(#${id}-label)`;
  return (
    <>
      <span className="sr-only">O</span>
      <svg viewBox="0 0 40 40" aria-hidden="true"
        className="logo-o -my-[0.15em] mr-[0.06em] inline-block h-[1.12em] w-[1.12em] overflow-visible align-[-0.24em]">
        <defs>
          <linearGradient id={`${id}-disc`} x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#9DFFBF" />
            <stop offset=".4" stopColor="#39FF7A" />
            <stop offset="1" stopColor="#00873A" />
          </linearGradient>
          <radialGradient id={`${id}-label`} cx="18" cy="17" r="8" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#0E3B22" />
            <stop offset="1" stopColor="#04170C" />
          </radialGradient>
        </defs>
        {/* The whole record spins: dashed grooves + a two-tone label make the motion visible */}
        <g className="logo-o-spin">
          <circle cx="20" cy="20" r="19" fill={disc} />
          {[
            [17, '18 4 6 3'], [15, '10 3 22 4'], [13, '6 2 14 3 9 2'], [11, '16 3 5 2'],
          ].map(([r, dash]) => (
            <circle key={r} cx="20" cy="20" r={r} fill="none" stroke={groove} strokeOpacity=".45" strokeWidth=".8"
              strokeDasharray={dash} strokeLinecap="round" />
          ))}
          {/* Small highlight on the grooves, spinning with the record */}
          <path d="M20 4.2A15.8 15.8 0 0 1 30.5 8.2" fill="none" stroke="#fff" strokeOpacity={onBrand ? 0.9 : 0.75}
            strokeWidth="1.1" strokeLinecap="round" />
          {/* Record label: two halves in different colors */}
          <circle cx="20" cy="20" r="8" fill={label} />
          <path d="M12 20a8 8 0 0 1 16 0z" fill={onBrand ? '#00C853' : '#00A844'} opacity=".85" />
          <path d="M20 15.2l1.3 2.9 3.2.35-2.4 2.15.7 3.1L20 22.1l-2.8 1.6.7-3.1-2.4-2.15 3.2-.35z"
            fill={onBrand ? '#FFFFFF' : '#C6FFD9'} />
          <circle cx="20" cy="20" r="1.1" fill={onBrand ? '#121212' : '#02140A'} />
        </g>
        {/* Glare (static, the record spins underneath) */}
        <path d="M20 20L8.5 4.8A19 19 0 0 1 15 1.7Z" fill="#fff" opacity={onBrand ? 0.18 : 0.4} />
        <path d="M20 20L31.5 35.2A19 19 0 0 1 25 38.3Z" fill="#fff" opacity={onBrand ? 0.1 : 0.22} />
        {/* Sparkle orbiting the rim */}
        <g className="logo-o-orbit">
          <path d="M20 -3.2Q20.5 -1.5 22.2 -1Q20.5 -.5 20 1.2Q19.5 -.5 17.8 -1Q19.5 -1.5 20 -3.2z"
            fill={onBrand ? '#121212' : '#FFFFFF'} />
        </g>
      </svg>
    </>
  );
}

// Full logo: shooting star + OTICKET wordmark (Righteous font, the O is a neon green vinyl record).
// onBrand = placed on the green background (header): black text, white record, star with a white glow outline.
export default function Logo({ className = '', mark = true, onBrand = false }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {mark && <LogoMark className={`-my-[0.3em] h-[2.4em] w-[2.4em] ${onBrand ? 'logo-mark-light' : ''}`} />}
      <span className={`font-logo tracking-[0.06em] ${onBrand ? 'text-ink' : ''}`}>
        <LetterO onBrand={onBrand} />TICKET
      </span>
    </span>
  );
}
