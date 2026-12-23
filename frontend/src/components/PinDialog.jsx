import { useEffect, useRef, useState } from 'react';
import { post } from '../api.js';
import { btnOutline, btnPrimary, fieldClass } from './ui.js';

const onlyDigits = (v) => v.replace(/\D/g, '').slice(0, 6);

function PinField({ label, value, onChange, autoFocus }) {
  return (
    <label className="flex flex-col gap-2 text-sm text-muted dark:text-muted-night">
      {label}
      <input type="password" inputMode="numeric" autoComplete="off" maxLength={6} autoFocus={autoFocus}
        value={value} onChange={(e) => onChange(onlyDigits(e.target.value))} placeholder="6 chữ số"
        className={`${fieldClass} text-center text-2xl tracking-[0.5em] text-ink dark:text-neutral-100`} />
    </label>
  );
}

// Account PIN dialog. Without a PIN, create one; forgot the PIN, reset it with the password.
// onUnlock(pin) is called when the PIN is valid (also right after creating/resetting); thrown errors are shown in the dialog.
export default function PinDialog({ title, subtitle, hasPin, onPinCreated, onUnlock, onClose }) {
  const ref = useRef(null);
  const [step, setStep] = useState(hasPin ? 'enter' : 'create'); // enter | create | reset
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Do not call close() on cleanup: StrictMode runs effects twice, and close() fires a "close" event
  // (asynchronously) that would close the dialog right away. When the component unmounts, the browser removes the backdrop.
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(pin)) { setError('Mã PIN gồm đúng 6 chữ số'); return; }
    if ((step === 'create' || step === 'reset') && pin !== pin2) { setError('Hai lần nhập mã PIN không khớp'); return; }
    setBusy(true);
    try {
      if (step === 'create' || step === 'reset') {
        await post('/tickets/pin', step === 'reset' ? { pin, password } : { pin });
        onPinCreated?.();
      }
      await onUnlock(pin);
    } catch (err) {
      if (err.data?.pin_not_set) setStep('create');
      setError(err.message);
      setPin(''); setPin2('');
      setBusy(false);
    }
  };

  const go = (next) => { setStep(next); setError(''); setPin(''); setPin2(''); setPassword(''); };

  return (
    <dialog ref={ref} onClose={onClose} aria-labelledby="pin-title"
      className="m-auto w-[min(30rem,92vw)] rounded-3xl border border-neutral-200 bg-white p-0 text-ink backdrop:bg-black/70 dark:border-night-line dark:bg-night-surface dark:text-neutral-100">
      <form onSubmit={submit} className="flex flex-col gap-4 p-7">
        <div>
          <h2 id="pin-title" className="text-2xl font-bold">{title}</h2>
          {subtitle && <p className="text-sm text-muted dark:text-muted-night">{subtitle}</p>}
        </div>
        {step === 'enter' && <p className="text-base">Nhập mã PIN 6 số của tài khoản để xem vé.</p>}
        {step === 'create' && (
          <p className="text-base">Vé của bạn được khóa để tránh bị người khác xem hoặc chụp lại mã QR. Hãy tạo mã PIN 6 số, bạn sẽ dùng nó mỗi lần xem vé.</p>
        )}
        {step === 'reset' && <p className="text-base">Nhập mật khẩu tài khoản để đặt lại mã PIN mới.</p>}

        {step === 'reset' && (
          <label className="flex flex-col gap-2 text-sm text-muted dark:text-muted-night">
            Mật khẩu tài khoản
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)}
              className={`${fieldClass} text-ink dark:text-neutral-100`} />
          </label>
        )}
        <PinField label={step === 'enter' ? 'Mã PIN' : 'Mã PIN mới'} value={pin} onChange={setPin} autoFocus />
        {(step === 'create' || step === 'reset') && <PinField label="Nhập lại mã PIN" value={pin2} onChange={setPin2} />}

        {error && <p role="alert" className="rounded-xl border border-brand px-4 py-3 text-sm">{error}</p>}

        <button type="submit" disabled={busy} className={`${btnPrimary} disabled:opacity-50`}>
          {busy ? 'Đang kiểm tra…' : step === 'enter' ? 'Xem vé' : 'Lưu mã PIN và xem vé'}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={onClose} className={`${btnOutline} h-12 text-sm`}>Đóng</button>
          {step === 'enter' && (
            <button type="button" onClick={() => go('reset')} className="text-sm underline focus-visible:outline-2 focus-visible:outline-brand">Quên mã PIN?</button>
          )}
          {step === 'reset' && (
            <button type="button" onClick={() => go('enter')} className="text-sm underline focus-visible:outline-2 focus-visible:outline-brand">Tôi nhớ mã PIN</button>
          )}
        </div>
      </form>
    </dialog>
  );
}
