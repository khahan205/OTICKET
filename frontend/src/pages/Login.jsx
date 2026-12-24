import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import AuthLayout, { Field, FormError } from '../components/AuthLayout.jsx';
import { btnPrimary } from '../components/ui.js';
import { tx } from '../i18n.jsx';

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from || '/';
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(form.email, form.password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title={tx('Đăng nhập')} subtitle={tx('Đăng nhập để mua vé và xem vé của bạn.')}>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <Field label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} placeholder="ten@email.com" />
        <Field label={tx('Mật khẩu')} type="password" autoComplete="current-password" required value={form.password} onChange={set('password')} placeholder={tx('Nhập mật khẩu')} />
        <FormError message={error} />
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full disabled:opacity-60`}>{busy ? tx('Đang đăng nhập…') : tx('Đăng nhập')}</button>
      </form>
      <p className="mt-7 text-center text-base text-muted dark:text-muted-night">
        {tx('Chưa có tài khoản?')}{' '}
        <Link to="/dang-ky" state={{ from }} className="font-semibold text-ink underline dark:text-neutral-100">{tx('Đăng ký')}</Link>
      </p>
    </AuthLayout>
  );
}
