import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';
import AuthLayout, { Field, FormError } from '../components/AuthLayout.jsx';
import { btnPrimary } from '../components/ui.js';
import { tx } from '../i18n.jsx';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from || '/';
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (form.password !== form.confirm) { setError(tx('Mật khẩu nhập lại không khớp')); return; }
    setBusy(true);
    setError('');
    try {
      const { confirm, ...fields } = form;
      await register(fields);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout title={tx('Tạo tài khoản')} subtitle={tx('Miễn phí. Chỉ mất một phút.')}>
      <form onSubmit={submit} className="flex flex-col gap-5">
        <Field label={tx('Họ tên')} autoComplete="name" required minLength={2} maxLength={100} value={form.full_name} onChange={set('full_name')} />
        <Field label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} placeholder="ten@email.com" />
        <Field label={tx('Số điện thoại (không bắt buộc)')} type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} placeholder="09xx xxx xxx" />
        <Field label={tx('Mật khẩu')} type="password" autoComplete="new-password" required minLength={8} value={form.password} onChange={set('password')} hint={tx('Ít nhất 8 ký tự')} />
        <Field label={tx('Nhập lại mật khẩu')} type="password" autoComplete="new-password" required value={form.confirm} onChange={set('confirm')} />
        <FormError message={error} />
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full disabled:opacity-60`}>{busy ? tx('Đang tạo tài khoản…') : tx('Đăng ký')}</button>
      </form>
      <p className="mt-7 text-center text-base text-muted dark:text-muted-night">
        {tx('Đã có tài khoản?')}{' '}
        <Link to="/dang-nhap" state={{ from }} className="font-semibold text-ink underline dark:text-neutral-100">{tx('Đăng nhập')}</Link>
      </p>
    </AuthLayout>
  );
}
