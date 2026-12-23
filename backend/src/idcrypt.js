import crypto from 'node:crypto';
import { config } from './config.js';

// NATIONAL ID ENCRYPTION in the database (AES-256-GCM).
// Stored as "v1:<base64(iv|tag|ciphertext)>". Old unencrypted values (12 digits) can still be read as usual.
// The key comes from ID_ENCRYPTION_KEY (64 hex chars). Without it, dev machines derive a key from JWT_SECRET;
// production requires its own key.

const PREFIX = 'v1:';

function loadKey() {
  const hex = process.env.ID_ENCRYPTION_KEY;
  if (hex) {
    if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
      console.error('ID_ENCRYPTION_KEY phải gồm đúng 64 ký tự hex (32 byte).');
      process.exit(1);
    }
    return Buffer.from(hex, 'hex');
  }
  if (config.isProd) {
    console.error('Thiếu ID_ENCRYPTION_KEY trong .env (bắt buộc khi chạy production).');
    process.exit(1);
  }
  return crypto.createHash('sha256').update(`oticket-cccd:${config.jwtSecret}`).digest();
}
const KEY = loadKey();

export const isEncrypted = (v) => typeof v === 'string' && v.startsWith(PREFIX);

export function encryptId(plain) {
  if (plain == null || plain === '') return null;
  if (isEncrypted(plain)) return plain;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
}

export function decryptId(value) {
  if (value == null || value === '') return null;
  if (!isEncrypted(value)) return value; // old unencrypted data
  try {
    const buf = Buffer.from(value.slice(PREFIX.length), 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null; // wrong key or corrupted data: do not leak the error
  }
}
