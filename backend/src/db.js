import 'dotenv/config';
import mysql from 'mysql2/promise';

// Pool = reusable connections, faster than opening a new connection per request
export const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'oticket',
  charset: 'utf8mb4',
  decimalNumbers: true, // return DECIMAL as numbers instead of strings
  dateStrings: true,    // return dates as 'YYYY-MM-DD HH:MM:SS', with no timezone shift
  waitForConnections: true,
  connectionLimit: 10,
});
