// Tailwind class strings reused in many places (same pill look as the rest of the site)
export const iconBtn =
  'flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-black/15 ' +
  'hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-brand ' +
  'dark:border-white/25 dark:hover:bg-white/10';

export const fieldClass =
  'h-14 w-full rounded-2xl border border-black/10 bg-white px-5 text-base outline-none placeholder:text-muted ' +
  'focus-visible:ring-2 focus-visible:ring-black/40 dark:border-white/10 dark:bg-[#1c1c1f] dark:placeholder:text-muted-night dark:focus-visible:ring-white/50';

// Main action: dark pill in light mode, glowing white pill in dark mode
export const btnPrimary =
  'flex h-14 items-center justify-center gap-2 rounded-full bg-[#28282a] px-8 text-base font-semibold text-white ' +
  'transition duration-300 hover:-translate-y-0.5 hover:bg-black disabled:translate-y-0 disabled:opacity-50 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ' +
  'dark:bg-white dark:text-black dark:shadow-[0_0_18px_rgb(255_255_255/0.25)] dark:hover:bg-white dark:hover:shadow-[0_0_28px_rgb(255_255_255/0.4)]';

export const btnOutline =
  'flex h-14 items-center justify-center gap-2 rounded-full border border-black/15 px-7 text-base font-semibold ' +
  'transition hover:border-black/40 focus-visible:outline-2 focus-visible:outline-brand ' +
  'dark:border-white/25 dark:bg-[#28282a] dark:text-[#c4c2c3] dark:hover:border-white/60 dark:hover:text-white';

// Card frame shared by event, poster and resale cards (same look as membership and blog cards):
// soft border, picture inset with its own rounded corners, glow on hover
export const cardShell =
  'glow-hover group flex h-full flex-col rounded-[1.75rem] border border-black/10 bg-white p-2.5 transition-colors ' +
  'hover:border-black/25 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand ' +
  'dark:border-white/10 dark:bg-[#1c1c1f] dark:hover:border-white/25';

// Small label laid over a picture: white pill, dark text
export const photoBadge =
  'flex items-center gap-1.5 whitespace-nowrap rounded-full bg-white/90 px-3 py-1 text-xs font-semibold text-black shadow-[0_4px_14px_rgb(0_0_0/0.25)] backdrop-blur';
