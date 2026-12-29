import { pool } from './db.js';

// Error with an HTTP status, so routes return the right message to the browser
export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// Run a group of statements in one transaction: either everything succeeds or nothing changes
// MySQL may abort one of two transactions that lock the same rows in a different order (a deadlock).
// Nothing was written, so it is safe to run the whole transaction again (side effects such as e-mails run after commit).
// The ticket rush load test (java/oticket-service --loadtest) showed this happening under heavy concurrency.
const DEADLOCK_RETRIES = 3;

export async function withTx(fn) {
  for (let attempt = 1; ; attempt += 1) {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (err.code !== 'ER_LOCK_DEADLOCK' || attempt > DEADLOCK_RETRIES) throw err;
    } finally {
      conn.release();
    }
    // Short random pause so the competing transactions do not collide again
    await new Promise((r) => setTimeout(r, 5 + Math.random() * 25 * attempt));
  }
}

// Route wrapper: HttpError becomes JSON { error, ... }, other errors go to Express
export const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...err.extra });
    next(err);
  }
};
