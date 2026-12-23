import 'dotenv/config';

// Secret key used to sign login tokens (JWT). Must be set in .env and long enough.
const secret = process.env.JWT_SECRET;
if (!secret || secret.length < 32) {
  console.error('\nThiếu JWT_SECRET trong backend/.env (cần ít nhất 32 ký tự).');
  console.error('Tạo một chuỗi ngẫu nhiên bằng lệnh sau, rồi dán vào .env:');
  console.error('  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  console.error('Ví dụ dòng trong .env:  JWT_SECRET=<chuỗi vừa tạo>\n');
  process.exit(1);
}

export const config = {
  jwtSecret: secret,
  jwtDays: 7,
  isProd: process.env.NODE_ENV === 'production',
};
