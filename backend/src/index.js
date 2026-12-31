import 'dotenv/config';
import './config.js';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pool } from './db.js';
import { migrate } from './migrate.js';
import lookups from './routes/lookups.js';
import resale from './routes/resale.js';
import events from './routes/events.js';
import seats from './routes/seats.js';
import orders from './routes/orders.js';
import tickets from './routes/tickets.js';
import authRoutes from './routes/auth.js';
import admin from './routes/admin.js';
import adminEvents from './routes/admin-events.js';
import checkin from './routes/checkin.js';
import payments from './routes/payments.js';
import blog from './routes/blog.js';
import favorites from './routes/favorites.js';
import memberships from './routes/memberships.js';
import show from './routes/show.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Running behind Nginx / Cloudflare / Render...: get the real client IP and detect HTTPS ("secure" cookie)
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
app.disable('x-powered-by');

app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173', credentials: true }));

// Optional Java service (java/oticket-service): reports, e-ticket PDFs, recommendations.
// Set JAVA_URL (e.g. http://localhost:8080) to serve it from this same origin under /jx in production.
// Registered before express.json() so request bodies are streamed through untouched.
if (process.env.JAVA_URL) {
  const target = new URL(process.env.JAVA_URL);
  app.use('/jx', (req, res) => {
    const up = http.request({
      hostname: target.hostname, port: target.port || 80, method: req.method, path: req.originalUrl,
      headers: { ...req.headers, host: target.host },
    }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', () => { if (!res.headersSent) res.status(503).json({ error: 'Dịch vụ Java chưa chạy' }); });
    req.pipe(up);
  });
}
app.use(express.json());
app.use(cookieParser());

// Check that the server and database are working
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, db: 'connected' });
  } catch (err) {
    res.status(500).json({ ok: false, db: 'error', code: err.code, message: err.message });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api', lookups);
app.use('/api/events', seats);
app.use('/api/events', events);
app.use('/api/events', show);
app.use('/api/orders', orders);
app.use('/api/tickets', tickets);
app.use('/api', resale);
app.use('/api', memberships);
app.use('/api', blog);
app.use('/api/favorites', favorites);
app.use('/api/admin/events', adminEvents);
app.use('/api/admin', admin);
app.use('/api/checkin', checkin);
app.use('/api/payments', payments);

app.use('/api', (_req, res) => res.status(404).json({ error: 'Không tìm thấy đường dẫn này' }));

// Production: the backend also serves the built website (frontend/dist), so only ONE process is needed
const DIST = process.env.FRONTEND_DIST
  || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend', 'dist');
// Skipped when the site is hosted elsewhere (e.g. API-only deploy on Render, frontend on Vercel)
if (isProd && fs.existsSync(path.join(DIST, 'index.html'))) {
  app.use(express.static(DIST, { index: false, maxAge: '7d', setHeaders: (res, file) => {
    if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  } }));
  // Every other path (e.g. /su-kien/abc) returns index.html for React Router to handle
  app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(DIST, 'index.html')) : next()));
}
app.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy đường dẫn này' }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Lỗi máy chủ' });
});

// Upgrade an old database (add new columns/tables) before accepting requests.
// If MySQL is not running, still start the server so /api/health can report the exact error.
try {
  await migrate();
} catch (err) {
  console.error('Chưa cập nhật được database:', err.code || err.message);
}

app.listen(PORT, () => {
  console.log(`OTICKET API chạy tại http://localhost:${PORT}`);
  console.log(`Kiểm tra kết nối: http://localhost:${PORT}/api/health`);
});
