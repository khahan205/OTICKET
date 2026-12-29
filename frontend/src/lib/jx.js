// Java service (java/oticket-service), reached at /jx through the same origin (Vite proxy in dev).
// Everything here is optional: when the Java service is not running, callers fall back to the Node API.
import { tx } from '../i18n.jsx';
import { CATEGORY_LABELS } from '../format.js';
import { practiceHistory } from './rush.js';

// Recently viewed events (newest first), sent to the recommender. Kept in this browser only.
const RECENT_KEY = 'oticket.recent';
export function recentViews() {
  try { const a = JSON.parse(localStorage.getItem(RECENT_KEY)); return Array.isArray(a) ? a : []; } catch { return []; }
}
export function rememberView(slug) {
  if (!slug) return;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify([slug, ...recentViews().filter((s) => s !== slug)].slice(0, 20))); } catch { /* ignore */ }
}

async function fail(res) {
  const data = await res.json().catch(() => ({}));
  const err = new Error(data.error ? tx(data.error) : tx('Lỗi {status}', { status: res.status }));
  err.status = res.status;
  return err;
}

// GET /jx/recommendations -> [{ event, score, reason }]
export async function recommendations({ exclude = '', limit = 8 } = {}) {
  const practiced = [...new Set(practiceHistory().map((r) => r.slug).filter(Boolean))].slice(0, 20);
  const qs = new URLSearchParams({ limit: String(limit), exclude, seen: recentViews().join(','), practiced: practiced.join(',') });
  const res = await fetch(`/jx/recommendations?${qs}`, { credentials: 'same-origin' });
  if (!res.ok) throw await fail(res);
  return (await res.json()).items;
}

// Downloads a file returned by the Java service (GET, or POST with a JSON body)
export async function download(path, { body, filename } = {}) {
  const res = await fetch(`/jx${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const err = await fail(res);
    // A 5xx without a JSON message comes from the proxy: the Java service is not running
    if (res.status >= 500 && err.message === tx('Lỗi {status}', { status: res.status })) throw new Error(tx('Dịch vụ Java (cổng 8080) chưa chạy'));
    throw err;
  }
  const name = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') || '')?.[1];
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name ? decodeURIComponent(name) : filename || 'oticket';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// Why an event is recommended, in the visitor's language
export function reasonText(r) {
  if (!r) return '';
  const category = CATEGORY_LABELS[r.category] || r.category || '';
  const v = { title: r.title, artist: r.artist, category };
  switch (r.type) {
    case 'artist': return tx('Cùng nghệ sĩ {artist}', v);
    case 'together': return tx('Người thích {title} cũng quan tâm', v);
    case 'practiced_self': return tx('Bạn đã luyện săn vé sự kiện này');
    case 'viewed_self': return tx('Bạn đã xem gần đây');
    case 'similar_bought': return tx('Gần giống {title} bạn đã mua vé', v);
    case 'similar_favorite': return tx('Gần giống {title} bạn đã thích', v);
    case 'similar_practice': return tx('Gần giống {title} bạn đã luyện săn vé', v);
    case 'similar_view': return tx('Gần giống {title} bạn vừa xem', v);
    case 'category_bought': return tx('Cùng thể loại {category} với vé bạn đã mua', v);
    case 'category_favorite': return tx('Cùng thể loại {category} với sự kiện bạn thích', v);
    case 'category_practice':
    case 'category_view': return tx('Cùng thể loại {category} bạn hay xem', v);
    case 'popular': return tx('Đang được nhiều người quan tâm');
    default: return category ? tx('Thể loại {category}', v) : '';
  }
}
