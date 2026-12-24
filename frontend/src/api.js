import { tx } from './i18n.jsx';
// Call the backend. The browser sends the login cookie automatically (credentials: 'same-origin').
async function request(method, path, { params = {}, body } = {}) {
  const entries = Object.entries(params).filter(([, v]) => v !== '' && v != null);
  const qs = new URLSearchParams(entries).toString();
  const res = await fetch(`/api${path}${qs ? `?${qs}` : ''}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    // Server messages are Vietnamese; known ones are translated through the dictionary
    const err = new Error(data.error ? tx(data.error) : tx('Lỗi {status}', { status: res.status }));
    err.status = res.status;
    err.data = data; // extra info from the server, e.g. conflict_seat_ids
    throw err;
  }
  return res.json();
}

// api('/events', { category: 'pop' }) -> GET /api/events?category=pop
export const api = (path, params) => request('GET', path, { params });
// post('/auth/login', { email, password }) -> POST /api/auth/login
export const post = (path, body) => request('POST', path, { body: body ?? {} });
export const put = (path, body) => request('PUT', path, { body: body ?? {} });
export const del = (path) => request('DELETE', path);
