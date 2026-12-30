import 'dotenv/config';
import mysql from 'mysql2/promise';

// Cloud MySQL (e.g. Aiven) needs TLS: DB_SSL=true. DB_SSL_CA = the provider's CA certificate (PEM text)
// to verify the server; without it the connection is still encrypted but the certificate is not checked.
export const dbSsl = process.env.DB_SSL === 'true'
  ? (process.env.DB_SSL_CA ? { ca: process.env.DB_SSL_CA.replace(/\\n/g, '\n') } : { rejectUnauthorized: false })
  : undefined;

// Pool = reusable connections, faster than opening a new connection per request
export const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'oticket',
  charset: 'utf8mb4',
  ssl: dbSsl,
  decimalNumbers: true, // return DECIMAL as numbers instead of strings
  dateStrings: true,    // return dates as 'YYYY-MM-DD HH:MM:SS', with no timezone shift
  waitForConnections: true,
  connectionLimit: 10,
});
