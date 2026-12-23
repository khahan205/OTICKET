// Validate user input, shared by registration and ticket holder info
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^(0|\+84)\d{9}$/;
export const ID_NUMBER_RE = /^\d{12}$/; // national ID numbers have 12 digits

export const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Strip spaces, dots, dashes; turn +84 into 0. Returns null if invalid.
export function normalizePhone(v) {
  const phone = str(v).replace(/[\s.-]/g, '');
  if (!PHONE_RE.test(phone)) return null;
  return phone.startsWith('+84') ? `0${phone.slice(3)}` : phone;
}

// 'YYYY-MM-DD' is a real date, between 1900 and today
export function isValidBirthDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s) return false;
  return d.getUTCFullYear() >= 1900 && d.getTime() <= Date.now();
}

// 012345678901 -> ••••••••8901 (display only)
// "Đêm Nhạc Mây 2027!" -> "dem-nhac-may-2027" (strip Vietnamese accents, keep only lowercase letters, digits, dashes)
export const slugify = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 150);
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const maskIdNumber = (s) => (s ? `${'•'.repeat(Math.max(0, s.length - 4))}${s.slice(-4)}` : null);
