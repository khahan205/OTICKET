import { getLang, tmap } from './i18n.jsx';

export const formatPrice = (n) => (getLang() === 'en'
  ? `${new Intl.NumberFormat('en-US').format(n)} ₫`
  : `${new Intl.NumberFormat('vi-VN').format(n)}đ`);

// Times from MySQL as 'YYYY-MM-DD HH:MM:SS' (local time, no timezone)
export const parseDT = (s) => new Date(String(s).replace(' ', 'T'));
const pad = (n) => String(n).padStart(2, '0');
const DAYS = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDate(s) {
  const d = parseDT(s);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}
export function formatTime(s) {
  const d = parseDT(s);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export const formatDateTime = (s) => `${formatDate(s)} · ${formatTime(s)}`;
// '19:00 - 23:59, 18 Tháng 10, 2027'
export function formatShowTime(start, end) {
  const d = parseDT(start);
  const range = end ? `${formatTime(start)} - ${formatTime(end)}` : formatTime(start);
  return getLang() === 'en'
    ? `${range}, ${MONTHS_EN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`
    : `${range}, ${d.getDate()} Tháng ${d.getMonth() + 1}, ${d.getFullYear()}`;
}
// '18 Th 12'
export const formatShortDate = (s) => {
  const d = parseDT(s);
  return getLang() === 'en' ? `${MONTHS_EN[d.getMonth()]} ${d.getDate()}` : `${d.getDate()} Th ${d.getMonth() + 1}`;
};
export const formatLongDateTime = (s) => `${(getLang() === 'en' ? DAYS_EN : DAYS)[parseDT(s).getDay()]}, ${formatDate(s)} · ${formatTime(s)}`;

export const CATEGORY_LABELS = tmap({
  pop: 'Pop', rock: 'Rock', edm: 'EDM', hiphop: 'Hip hop', indie: 'Indie',
  classical: 'Cổ điển', jazz: 'Jazz', festival: 'Festival', other: 'Khác',
});

// Image file naming: put them in public/images/... named by slug (see README)
// Shared image for events without their own poster/banner. Replace the file (or change this path) to use another image.
export const DEFAULT_EVENT_IMAGE = '/images/default-event.gif';
export const posterSources = (e) => [e.poster_url, `/images/posters/${e.slug}.jpg`, DEFAULT_EVENT_IMAGE];
// Site-wide concert photo: backdrop for hero frames when an event has no artwork of its own
export const CROWD_IMAGE = '/images/site/concert-crowd.jpg';
// Stage lights over a cheering crowd: the background of the whole site and the cover page
export const STAGE_IMAGE = '/images/site/stage-lights.jpg';
// Stadium full of lightsticks: the cover page photo
export const COVER_IMAGE = '/images/site/cover-stadium.jpg';
// Hero frames: the event's own banner / poster if any, otherwise the concert photo (never the pixel-art placeholder)
export const heroSources = (e) => [`/images/banners/${e.slug}.jpg`, e.poster_url, `/images/posters/${e.slug}.jpg`, CROWD_IMAGE];
export const bannerSources = (e) => [`/images/banners/${e.slug}.jpg`, e.poster_url, `/images/posters/${e.slug}.jpg`, DEFAULT_EVENT_IMAGE];
export const artistSources = (a) => [a.image_url, `/images/artists/${a.slug}.jpg`];
export const venueSources = (v) => [`/images/venues/venue-${v.id}.jpg`];

// 600 seconds -> "10:00"
export function formatCountdown(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}
