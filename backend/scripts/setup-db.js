// First-time setup of an EMPTY database (e.g. a new cloud MySQL): tables, base data, every venue layout
// in database/layouts and the demo events, in that order.
// Run:  cd backend && npm run setup-db
// Refuses to run if the tables already exist, so it can never wipe real data.
import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { dbSsl } from '../src/db.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const dbName = process.env.DB_NAME || 'oticket';
// The SQL files create and use a database called "oticket"; follow DB_NAME if it is different
const sql = (file) => fs.readFileSync(path.join(root, 'database', file), 'utf8')
  .replace(/\b(DATABASE IF NOT EXISTS|USE)\s+oticket\b/g, `$1 \`${dbName}\``);

const conn = await mysql.createConnection({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  ssl: dbSsl,
  multipleStatements: true,
  charset: 'utf8mb4',
});
const [[found]] = await conn.query(
  'SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema = ? AND table_name = ?', [dbName, 'users']);
if (found.n > 0) {
  console.error(`Database "${dbName}" đã có dữ liệu, không chạy lại để tránh mất dữ liệu.`);
  await conn.end();
  process.exit(1);
}
console.log('1/4 Tạo bảng...');
await conn.query(sql('oticket_schema.sql'));
console.log('2/4 Dữ liệu gốc...');
await conn.query(sql('oticket_seed.sql'));
await conn.end();

const run = (script, ...args) => {
  const r = spawnSync(process.execPath, [path.join('scripts', script), ...args], { stdio: 'inherit', cwd: path.join(root, 'backend') });
  if (r.status !== 0) process.exit(r.status || 1);
};
const layouts = fs.readdirSync(path.join(root, 'database', 'layouts')).filter((f) => f.endsWith('.json'));
console.log(`3/4 Sơ đồ ghế (${layouts.length} sự kiện)...`);
for (const f of layouts) run('import-layout.js', path.join('..', 'database', 'layouts', f));
console.log('4/4 Sự kiện mẫu...');
run('seed-demo.js');
console.log('Xong. Database đã sẵn sàng.');
