import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, del, post, put } from '../api.js';
import { ConfirmDelete, Field, Notice, area, input, panel } from '../components/adminUi.jsx';
import Icon from '../components/Icon.jsx';
import { btnOutline, btnPrimary } from '../components/ui.js';
import { download } from '../lib/jx.js';
import { formatDateTime, formatPrice } from '../format.js';

// ADMIN: EVENTS (info, shows, ticket tiers, zones) and CHECK-IN STAFF

export const STATUS_LABEL = { draft: 'Nháp', on_sale: 'Đang bán', sold_out: 'Hết vé', ended: 'Đã kết thúc', cancelled: 'Đã hủy' };
const STATUS_CLS = {
  draft: 'bg-neutral-200 text-ink dark:bg-night-line dark:text-ice',
  on_sale: 'bg-brand text-white',
  sold_out: 'bg-amber-300 text-ink',
  ended: 'bg-neutral-300 text-ink dark:bg-neutral-600 dark:text-ice',
  cancelled: 'bg-red-500 text-white',
};
const ASSIGN_LABEL = { pick: 'Khách tự chọn ghế', random: 'Bốc ngẫu nhiên', payment_order: 'Theo thứ tự thanh toán' };

const small = `${btnPrimary} h-11 px-4 text-sm`;
const smallOutline = `${btnOutline} h-11 px-4 text-sm`;
const cellInput = 'h-10 w-full rounded-lg border border-neutral-300 bg-white px-2 text-sm focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface';

// 'YYYY-MM-DD HH:MM:SS' <-> datetime-local input value
const toInput = (s) => (s ? String(s).slice(0, 16).replace(' ', 'T') : '');

function StatusBadge({ status }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_CLS[status]}`}>{STATUS_LABEL[status]}</span>;
}

// Run an action and show the result
function useAction() {
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState('');
  const run = async (key, fn, okText = 'Đã lưu.') => {
    setBusy(key);
    setMsg({ kind: '', text: '' });
    try {
      const r = await fn();
      setMsg({ kind: 'ok', text: okText });
      return r ?? true;
    } catch (e) {
      setMsg({ kind: 'err', text: e.message });
      return null;
    } finally {
      setBusy('');
    }
  };
  return { msg, setMsg, busy, run };
}

// ---------- General info (used for both creating and editing) ----------

function InfoFields({ f, set, opt }) {
  return (
    <>
      <Field label="Tên sự kiện" wide><input className={input} value={f.title} onChange={(e) => set({ title: e.target.value })} required minLength={3} maxLength={200} /></Field>
      <Field label="Slug (đường dẫn)" hint="Để trống thì tự tạo từ tên"><input className={input} value={f.slug} onChange={(e) => set({ slug: e.target.value })} /></Field>
      <Field label="Thể loại">
        <select className={input} value={f.category} onChange={(e) => set({ category: e.target.value })}>
          {opt.categories.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
        </select>
      </Field>
      <Field label="Trạng thái" hint="Nháp = chưa hiện trên web">
        <select className={input} value={f.status} onChange={(e) => set({ status: e.target.value })}>
          {opt.statuses.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </Field>
      <Field label="Ban tổ chức">
        <select className={input} value={f.organizer_id ?? ''} onChange={(e) => set({ organizer_id: e.target.value })}>
          <option value="">Không</option>
          {opt.organizers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </Field>
      <Field label="Nghệ sĩ" wide hint="Giữ Ctrl (Mac: Cmd) để chọn nhiều. Người đứng đầu danh sách là nghệ sĩ chính.">
        <select multiple className={`${area} h-36`} value={f.artist_ids.map(String)}
          onChange={(e) => set({ artist_ids: [...e.target.selectedOptions].map((o) => Number(o.value)) })}>
          {opt.artists.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </Field>
      <Field label="Giới thiệu" wide><textarea className={area} rows={4} value={f.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Field>
      <Field label="Ảnh poster (đường dẫn)" hint="Ví dụ /images/posters/ten-anh.jpg"><input className={input} value={f.poster_url ?? ''} onChange={(e) => set({ poster_url: e.target.value })} /></Field>
      <Field label="Màu chủ đạo"><input type="color" className="h-12 w-full rounded-xl" value={f.accent_color || '#00C853'} onChange={(e) => set({ accent_color: e.target.value })} /></Field>
      <Field label="Số vé tối đa mỗi đơn"><input type="number" min={1} max={10} className={input} value={f.max_tickets_per_order} onChange={(e) => set({ max_tickets_per_order: e.target.value })} /></Field>
      <Field label="Giá bán lại tối đa (% giá gốc)" hint="100 = không cao hơn giá gốc">
        <input type="number" min={1} max={300} className={input} value={f.resale_max_price_pct} disabled={!f.allow_resale}
          onChange={(e) => set({ resale_max_price_pct: e.target.value })} />
      </Field>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="h-5 w-5 accent-brand" checked={f.allow_resale} onChange={(e) => set({ allow_resale: e.target.checked })} />
        Cho phép khách bán lại vé
      </label>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input type="checkbox" className="h-5 w-5 accent-brand" checked={f.is_featured} onChange={(e) => set({ is_featured: e.target.checked })} />
        Nổi bật trên trang chủ
      </label>
    </>
  );
}

const infoBody = (f) => ({
  ...f,
  max_tickets_per_order: Number(f.max_tickets_per_order),
  resale_max_price_pct: Number(f.resale_max_price_pct),
});

// Times of one show
function ShowTimeFields({ s, set, withTitle }) {
  return (
    <>
      {withTitle && <Field label="Tên suất" hint="Ví dụ: Đêm 1, Ngày 18/10"><input className={input} value={s.title ?? ''} onChange={(e) => set({ title: e.target.value })} /></Field>}
      <Field label="Bắt đầu"><input type="datetime-local" className={input} value={s.starts_at} onChange={(e) => set({ starts_at: e.target.value })} required /></Field>
      <Field label="Kết thúc"><input type="datetime-local" className={input} value={s.ends_at} onChange={(e) => set({ ends_at: e.target.value })} /></Field>
      <Field label="Mở cửa"><input type="datetime-local" className={input} value={s.doors_open_at} onChange={(e) => set({ doors_open_at: e.target.value })} /></Field>
      <Field label="Mở bán vé"><input type="datetime-local" className={input} value={s.sale_starts_at} onChange={(e) => set({ sale_starts_at: e.target.value })} required /></Field>
      <Field label="Đóng bán vé" hint="Để trống = bán đến giờ diễn"><input type="datetime-local" className={input} value={s.sale_ends_at} onChange={(e) => set({ sale_ends_at: e.target.value })} /></Field>
    </>
  );
}
const emptyShow = () => ({ title: '', starts_at: '', ends_at: '', doors_open_at: '', sale_starts_at: '', sale_ends_at: '' });

// ---------- Create event ----------

function CreateEvent({ opt, onCreated, onCancel }) {
  const [f, setF] = useState({
    title: '', slug: '', category: 'pop', status: 'draft', organizer_id: '', artist_ids: [], description: '', poster_url: '',
    accent_color: '#00C853', max_tickets_per_order: 6, allow_resale: false, resale_max_price_pct: 100, is_featured: false,
  });
  const [mode, setMode] = useState('template');
  const [templateId, setTemplateId] = useState(opt.templates[0]?.id ?? '');
  const [venueId, setVenueId] = useState(opt.venues.find((v) => v.seats > 0)?.id ?? '');
  const [shows, setShows] = useState([emptyShow()]);
  const { msg, busy, run } = useAction();
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const setShow = (i, patch) => setShows((list) => list.map((s, j) => (j === i ? { ...s, ...patch } : s)));

  const submit = async (e) => {
    e.preventDefault();
    const r = await run('create', () => post('/admin/events', {
      ...infoBody(f),
      layout: mode === 'template' ? { mode, show_id: Number(templateId) } : { mode, venue_id: Number(venueId) },
      shows,
    }), 'Đã tạo sự kiện.');
    if (r?.id) onCreated(r.id);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-6" aria-label="Tạo sự kiện mới">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onCancel} className={smallOutline}><Icon name="left" className="h-5 w-5" /> Danh sách sự kiện</button>
        <h2 className="text-xl font-bold">Tạo sự kiện mới</h2>
      </div>

      <section className={`${panel} flex flex-col gap-4`}>
        <h3 className="text-lg font-bold">1. Thông tin chung</h3>
        <div className="grid gap-4 sm:grid-cols-2"><InfoFields f={f} set={set} opt={opt} /></div>
      </section>

      <section className={`${panel} flex flex-col gap-4`}>
        <h3 className="text-lg font-bold">2. Sơ đồ chỗ ngồi</h3>
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex items-start gap-3">
            <input type="radio" name="layout" className="mt-1 h-5 w-5 accent-brand" checked={mode === 'template'} onChange={() => setMode('template')} />
            <span><b>Chép từ một suất diễn có sẵn</b> (khuyên dùng): giữ nguyên tên khu, hạng vé, giá, cách xếp ghế, sân khấu. Sau đó bạn sửa giá ở bước sau.</span>
          </label>
          {mode === 'template' && (
            <select className={input} value={templateId} onChange={(e) => setTemplateId(e.target.value)} aria-label="Suất diễn mẫu">
              {opt.templates.map((t) => (
                <option key={t.id} value={t.id}>{t.title} · {t.venue_name} · {t.seats.toLocaleString('vi-VN')} chỗ</option>
              ))}
            </select>
          )}
          <label className="flex items-start gap-3">
            <input type="radio" name="layout" className="mt-1 h-5 w-5 accent-brand" checked={mode === 'venue'} onChange={() => setMode('venue')} />
            <span><b>Dùng toàn bộ sơ đồ của một địa điểm</b>: mỗi khu thành một hạng vé giá 500.000đ, khách tự chọn ghế. Sửa lại tên, giá, gộp khu ở bước sau.</span>
          </label>
          {mode === 'venue' && (
            <select className={input} value={venueId} onChange={(e) => setVenueId(e.target.value)} aria-label="Địa điểm">
              {opt.venues.filter((v) => v.seats > 0).map((v) => (
                <option key={v.id} value={v.id}>{v.name} ({v.city}) · {v.sections} khu · {v.seats.toLocaleString('vi-VN')} chỗ</option>
              ))}
            </select>
          )}
          <p className="text-muted dark:text-muted-night">
            Địa điểm mới chưa có sơ đồ? Nhập sơ đồ bằng lệnh <code>npm run import-layout</code> trong thư mục backend, rồi quay lại đây.
          </p>
        </div>
      </section>

      <section className={`${panel} flex flex-col gap-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold">3. Suất diễn ({shows.length})</h3>
          <button type="button" onClick={() => setShows((l) => [...l, { ...emptyShow(), ...l[l.length - 1], title: '' }])} className={smallOutline}>+ Thêm suất</button>
        </div>
        <p className="text-sm text-muted dark:text-muted-night">
          Một suất = sự kiện thường. Từ hai suất trở lên, mỗi suất có kho ghế và giá vé riêng, trang sự kiện hiện lịch các suất để khách chọn.
        </p>
        {shows.map((s, i) => (
          <div key={i} className="rounded-xl border border-neutral-200 p-4 dark:border-night-line">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-semibold">{shows.length > 1 ? `Suất ${i + 1}` : 'Thời gian'}</span>
              {shows.length > 1 && <button type="button" onClick={() => setShows((l) => l.filter((_, j) => j !== i))} className="text-sm underline">Bỏ suất này</button>}
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <ShowTimeFields s={s} set={(p) => setShow(i, p)} withTitle={shows.length > 1} />
            </div>
          </div>
        ))}
      </section>

      <Notice msg={msg} />
      <div className="flex gap-3">
        <button type="submit" disabled={busy === 'create'} className={`${btnPrimary} disabled:opacity-50`}>{busy === 'create' ? 'Đang tạo… (chép ghế có thể mất vài giây)' : 'Tạo sự kiện'}</button>
        <button type="button" onClick={onCancel} className={btnOutline}>Hủy</button>
      </div>
    </form>
  );
}

// ---------- Ticket tiers and zones of a show ----------

function TierRow({ showId, t, onDone }) {
  const [f, setF] = useState({ name: t.name, price: t.price, color: t.color, description: t.description ?? '' });
  const { msg, busy, run } = useAction();
  const changed = f.name !== t.name || Number(f.price) !== t.price || f.color !== t.color || f.description !== (t.description ?? '');
  const save = async () => { if (await run('save', () => put(`/admin/events/shows/${showId}/tiers/${t.id}`, { ...f, price: Number(f.price) }))) onDone(); };
  const remove = async () => { if (await run('del', () => del(`/admin/events/shows/${showId}/tiers/${t.id}`), 'Đã xóa.')) onDone(); };
  return (
    <tr className="border-t border-neutral-200 align-top dark:border-night-line">
      <td className="p-2"><input type="color" aria-label="Màu" className="h-10 w-10 rounded" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></td>
      <td className="p-2"><input aria-label="Tên hạng" className={cellInput} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></td>
      <td className="p-2"><input aria-label="Giá" type="number" min={1000} step={1000} className={`${cellInput} w-32`} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></td>
      <td className="p-2"><input aria-label="Quyền lợi" className={cellInput} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Quyền lợi (không bắt buộc)" /></td>
      <td className="whitespace-nowrap p-2 text-sm">{t.sold}/{t.seats}</td>
      <td className="p-2">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={save} disabled={!changed || busy} className="text-sm font-semibold underline disabled:opacity-40">{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</button>
          {t.seats === 0 && <ConfirmDelete onConfirm={remove} />}
        </div>
        {msg.kind === 'err' && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-300">{msg.text}</p>}
      </td>
    </tr>
  );
}

function NewTierRow({ showId, onDone }) {
  const [f, setF] = useState({ name: '', price: 500000, color: '#2979FF' });
  const { msg, busy, run } = useAction();
  const add = async () => {
    if (await run('add', () => post(`/admin/events/shows/${showId}/tiers`, { ...f, price: Number(f.price) }))) {
      setF({ name: '', price: 500000, color: '#2979FF' });
      onDone();
    }
  };
  return (
    <tr className="border-t border-dashed border-neutral-300 dark:border-night-line">
      <td className="p-2"><input type="color" aria-label="Màu hạng mới" className="h-10 w-10 rounded" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} /></td>
      <td className="p-2"><input aria-label="Tên hạng mới" className={cellInput} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Tên hạng mới" /></td>
      <td className="p-2"><input aria-label="Giá hạng mới" type="number" min={1000} step={1000} className={`${cellInput} w-32`} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></td>
      <td className="p-2 text-xs text-muted dark:text-muted-night" colSpan={2}>Thêm xong, chuyển khu vào hạng này ở bảng Khu.</td>
      <td className="p-2">
        <button type="button" onClick={add} disabled={!f.name.trim() || busy} className="text-sm font-semibold underline disabled:opacity-40">+ Thêm</button>
        {msg.kind === 'err' && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-300">{msg.text}</p>}
      </td>
    </tr>
  );
}

function SectionRow({ showId, s, tiers, onDone }) {
  const [f, setF] = useState({ zone_name: s.zone_name, tier_id: s.tier_id, seat_assignment: s.seat_assignment });
  const { msg, busy, run } = useAction();
  const changed = f.zone_name !== s.zone_name || Number(f.tier_id) !== s.tier_id || f.seat_assignment !== s.seat_assignment;
  const save = async () => { if (await run('save', () => put(`/admin/events/shows/${showId}/sections/${s.section_id}`, { ...f, tier_id: Number(f.tier_id) }))) onDone(); };
  return (
    <tr className="border-t border-neutral-200 align-top dark:border-night-line">
      <td className="p-2 text-sm font-semibold">{s.zone_code}</td>
      <td className="p-2"><input aria-label={`Tên khu ${s.zone_code}`} className={cellInput} value={f.zone_name} onChange={(e) => setF({ ...f, zone_name: e.target.value })} /></td>
      <td className="p-2">
        <select aria-label={`Hạng vé của khu ${s.zone_code}`} className={cellInput} value={f.tier_id} onChange={(e) => setF({ ...f, tier_id: Number(e.target.value) })}>
          {tiers.map((t) => <option key={t.id} value={t.id}>{t.name} · {formatPrice(t.price)}</option>)}
        </select>
      </td>
      <td className="p-2">
        {s.kind === 'seated' ? (
          <select aria-label={`Cách xếp ghế khu ${s.zone_code}`} className={cellInput} value={f.seat_assignment} onChange={(e) => setF({ ...f, seat_assignment: e.target.value })}>
            {Object.entries(ASSIGN_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        ) : <span className="text-sm text-muted dark:text-muted-night">Khu đứng</span>}
      </td>
      <td className="whitespace-nowrap p-2 text-sm">{s.sold}/{s.seats}</td>
      <td className="p-2">
        <button type="button" onClick={save} disabled={!changed || busy} className="text-sm font-semibold underline disabled:opacity-40">{busy ? 'Đang lưu…' : 'Lưu'}</button>
        {msg.kind === 'err' && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-300">{msg.text}</p>}
      </td>
    </tr>
  );
}

function ShowCard({ show, index, multi, onChanged }) {
  const [f, setF] = useState({
    title: show.title, status: show.status, starts_at: toInput(show.starts_at), ends_at: toInput(show.ends_at),
    doors_open_at: toInput(show.doors_open_at), sale_starts_at: toInput(show.sale_starts_at), sale_ends_at: toInput(show.sale_ends_at),
  });
  const { msg, busy, run } = useAction();
  const sold = show.tiers.reduce((a, t) => a + t.sold, 0);
  const seats = show.tiers.reduce((a, t) => a + t.seats, 0);
  const save = async (e) => { e.preventDefault(); if (await run('save', () => put(`/admin/events/shows/${show.id}`, f))) onChanged(); };
  const remove = async () => { if (await run('del', () => del(`/admin/events/shows/${show.id}`), 'Đã xóa suất.')) onChanged(); };

  return (
    <section className={`${panel} flex flex-col gap-5`} aria-label={multi ? `Suất ${index + 1}` : 'Suất diễn'}>
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-lg font-bold">{multi ? `Suất ${index + 1}: ${show.title}` : 'Thời gian và bán vé'}</h3>
        <StatusBadge status={show.status} />
        <span className="text-sm text-muted dark:text-muted-night">Đã bán {sold.toLocaleString('vi-VN')}/{seats.toLocaleString('vi-VN')} chỗ · {show.paid_orders} đơn</span>
        {multi && show.paid_orders === 0 && <span className="ml-auto"><ConfirmDelete label="Xóa suất" onConfirm={remove} /></span>}
      </div>

      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <ShowTimeFields s={f} set={(p) => setF((x) => ({ ...x, ...p }))} withTitle={multi} />
          <Field label="Trạng thái suất">
            <select className={input} value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
        </div>
        <Notice msg={msg} />
        <div><button type="submit" disabled={busy} className={small}>{busy === 'save' ? 'Đang lưu…' : 'Lưu thời gian'}</button></div>
      </form>

      <div>
        <h4 className="mb-2 font-bold">Hạng vé và giá</h4>
        <p className="mb-2 text-sm text-muted dark:text-muted-night">Đổi giá chỉ áp cho vé bán sau; vé đã mua giữ nguyên giá lúc mua.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-left">
            <thead className="text-sm text-muted dark:text-muted-night">
              <tr><th className="p-2">Màu</th><th className="p-2">Tên hạng</th><th className="p-2">Giá (đồng)</th><th className="p-2">Quyền lợi</th><th className="p-2">Đã bán</th><th className="p-2" /></tr>
            </thead>
            <tbody>
              {show.tiers.map((t) => <TierRow key={`${t.id}-${t.price}-${t.name}-${t.seats}`} showId={show.id} t={t} onDone={onChanged} />)}
              <NewTierRow showId={show.id} onDone={onChanged} />
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h4 className="mb-2 font-bold">Khu mở bán ({show.sections.length})</h4>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full min-w-[46rem] text-left">
            <thead className="sticky top-0 bg-white text-sm text-muted dark:bg-night-surface dark:text-muted-night">
              <tr><th className="p-2">Mã</th><th className="p-2">Tên khu</th><th className="p-2">Hạng vé</th><th className="p-2">Cách xếp ghế</th><th className="p-2">Đã bán</th><th className="p-2" /></tr>
            </thead>
            <tbody>
              {show.sections.map((s) => (
                <SectionRow key={`${s.section_id}-${s.tier_id}-${s.zone_name}-${s.seat_assignment}`} showId={show.id} s={s} tiers={show.tiers} onDone={onChanged} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

// ---------- Edit event ----------

function EventEditor({ id, opt, onBack }) {
  const [ev, setEv] = useState(null);
  const [f, setF] = useState(null);
  const [adding, setAdding] = useState(null);
  const [error, setError] = useState('');
  const info = useAction();
  const addAct = useAction();

  const load = useCallback(() => api(`/admin/events/${id}`).then((d) => {
    setEv(d);
    setF((old) => old ?? {
      title: d.title, slug: d.slug, category: d.category, status: d.status, organizer_id: d.organizer_id ?? '', artist_ids: d.artist_ids,
      description: d.description ?? '', poster_url: d.poster_url ?? '', accent_color: d.accent_color ?? '#00C853',
      max_tickets_per_order: d.max_tickets_per_order, allow_resale: d.allow_resale, resale_max_price_pct: d.resale_max_price_pct, is_featured: d.is_featured,
    });
  }).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  if (error) return <p role="alert">{error}</p>;
  if (!ev || !f) return <p className="text-sm text-muted dark:text-muted-night">Đang tải…</p>;

  const saveInfo = async (e) => { e.preventDefault(); if (await info.run('save', () => put(`/admin/events/${id}`, infoBody(f)))) load(); };
  const remove = async () => { if (await info.run('del', () => del(`/admin/events/${id}`), 'Đã xóa sự kiện.')) onBack(); };
  const addShow = async (e) => {
    e.preventDefault();
    if (await addAct.run('add', () => post(`/admin/events/${id}/shows`, adding), 'Đã thêm suất diễn (ở trạng thái Nháp).')) { setAdding(null); load(); }
  };
  const anyOrders = ev.shows.some((s) => s.paid_orders > 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className={smallOutline}><Icon name="left" className="h-5 w-5" /> Danh sách sự kiện</button>
        <h2 className="text-xl font-bold">{ev.title}</h2>
        <StatusBadge status={ev.status} />
        <Link to={`/su-kien/${ev.slug}`} className="text-sm font-semibold underline">Xem trang sự kiện</Link>
        <span className="text-sm text-muted dark:text-muted-night">{ev.venue.name}, {ev.venue.city}</span>
      </div>

      <form onSubmit={saveInfo} className={`${panel} flex flex-col gap-4`} aria-label="Thông tin chung">
        <h3 className="text-lg font-bold">Thông tin chung</h3>
        <div className="grid gap-4 sm:grid-cols-2"><InfoFields f={f} set={(p) => setF((x) => ({ ...x, ...p }))} opt={opt} /></div>
        {ev.multi_show && <p className="text-sm text-muted dark:text-muted-night">Thể loại, ban tổ chức, số vé mỗi đơn và quy định bán lại được áp cho mọi suất.</p>}
        <Notice msg={info.msg} />
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" disabled={info.busy} className={small}>{info.busy === 'save' ? 'Đang lưu…' : 'Lưu thông tin'}</button>
          {!anyOrders && <ConfirmDelete label="Xóa sự kiện" onConfirm={remove} />}
          {anyOrders && <span className="text-sm text-muted dark:text-muted-night">Đã có đơn hàng nên không xóa được, chỉ đổi trạng thái sang Đã hủy.</span>}
        </div>
      </form>

      {ev.shows.map((s, i) => <ShowCard key={s.id} show={s} index={i} multi={ev.multi_show} onChanged={load} />)}

      {ev.multi_show && (
        adding ? (
          <form onSubmit={addShow} className={`${panel} flex flex-col gap-4`} aria-label="Thêm suất diễn">
            <h3 className="text-lg font-bold">Thêm suất diễn</h3>
            <p className="text-sm text-muted dark:text-muted-night">Suất mới chép sơ đồ, hạng vé và giá của suất 1.</p>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><ShowTimeFields s={adding} set={(p) => setAdding((x) => ({ ...x, ...p }))} withTitle /></div>
            <Notice msg={addAct.msg} />
            <div className="flex gap-3">
              <button type="submit" disabled={addAct.busy} className={small}>{addAct.busy ? 'Đang thêm…' : 'Thêm suất'}</button>
              <button type="button" onClick={() => setAdding(null)} className={smallOutline}>Hủy</button>
            </div>
          </form>
        ) : (
          <div><button type="button" onClick={() => setAdding(emptyShow())} className={smallOutline}>+ Thêm suất diễn</button></div>
        )
      )}
    </div>
  );
}

// ---------- List ----------

export function EventAdmin() {
  const [opt, setOpt] = useState(null);
  const [rows, setRows] = useState(null);
  const [view, setView] = useState({ kind: 'list' }); // list | create | edit
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [report, setReport] = useState({ busy: '', msg: '' });

  // Sales reports come from the Java service (java/oticket-service)
  const getReport = async (r, ext) => {
    setReport({ busy: `${r.id}.${ext}`, msg: '' });
    try {
      await download(`/reports/events/${r.id}.${ext}`, { filename: `bao-cao-${r.slug || r.id}.${ext}` });
      setReport({ busy: '', msg: '' });
    } catch (e) {
      setReport({ busy: '', msg: `Không tải được báo cáo: ${e.message}` });
    }
  };

  const reload = useCallback(() => api('/admin/events').then(setRows).catch((e) => setError(e.message)), []);
  useEffect(() => {
    api('/admin/events/options').then(setOpt).catch((e) => setError(e.message));
    reload();
  }, [reload]);

  const back = () => { setView({ kind: 'list' }); reload(); window.scrollTo({ top: 0 }); };
  if (error) return <p role="alert">{error}</p>;
  if (!opt || !rows) return <p className="text-sm text-muted dark:text-muted-night">Đang tải…</p>;
  if (view.kind === 'create') return <CreateEvent opt={opt} onCancel={back} onCreated={(id) => { setView({ kind: 'edit', id }); window.scrollTo({ top: 0 }); }} />;
  if (view.kind === 'edit') return <EventEditor key={view.id} id={view.id} opt={opt} onBack={back} />;

  const list = rows.filter((r) => !q.trim() || r.title.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <section className={panel} aria-label="Danh sách sự kiện">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-bold">Sự kiện ({rows.length})</h2>
        <input className={`${input} h-11 max-w-xs`} placeholder="Tìm theo tên…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm sự kiện" />
        <button type="button" onClick={() => setView({ kind: 'create' })} className={`${small} ml-auto`}>+ Tạo sự kiện</button>
      </div>
      {report.msg && <p role="alert" className="mb-3 text-sm font-semibold text-red-600 dark:text-red-400">{report.msg}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[48rem] text-left text-sm">
          <thead className="text-muted dark:text-muted-night">
            <tr><th className="p-2">Sự kiện</th><th className="p-2">Trạng thái</th><th className="p-2">Thời gian</th><th className="p-2">Suất</th><th className="p-2">Đã bán</th><th className="p-2">Báo cáo</th><th className="p-2" /></tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.id} className="border-t border-neutral-200 dark:border-night-line">
                <td className="p-2">
                  <p className="font-semibold">{r.title}{r.is_featured ? ' ★' : ''}</p>
                  <p className="text-xs text-muted dark:text-muted-night">{r.venue_name}, {r.city}{r.allow_resale ? ' · cho bán lại' : ''}</p>
                </td>
                <td className="p-2"><StatusBadge status={r.status} /></td>
                <td className="whitespace-nowrap p-2">{formatDateTime(r.starts_at)}</td>
                <td className="p-2">{r.show_count || 1}</td>
                <td className="whitespace-nowrap p-2">{r.seats_total ? `${r.seats_sold.toLocaleString('vi-VN')}/${r.seats_total.toLocaleString('vi-VN')}` : '—'}</td>
                <td className="whitespace-nowrap p-2">
                  {['xlsx', 'pdf'].map((ext) => (
                    <button key={ext} type="button" onClick={() => getReport(r, ext)} disabled={!!report.busy}
                      aria-label={`Tải báo cáo ${ext === 'xlsx' ? 'Excel' : 'PDF'} của ${r.title}`}
                      className="mr-3 font-semibold underline disabled:opacity-50">
                      {report.busy === `${r.id}.${ext}` ? 'Đang tạo…' : ext === 'xlsx' ? 'Excel' : 'PDF'}
                    </button>
                  ))}
                </td>
                <td className="p-2"><button type="button" onClick={() => setView({ kind: 'edit', id: r.id })} className="font-semibold underline">Quản lý</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ---------- Check-in staff ----------

export function StaffAdmin() {
  const [rows, setRows] = useState(null);
  const [email, setEmail] = useState('');
  const { msg, busy, run } = useAction();
  const load = useCallback(() => api('/admin/staff').then(setRows), []);
  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (await run('add', () => post('/admin/staff', { email }), 'Đã cấp quyền soát vé.')) { setEmail(''); load(); }
  };
  const revoke = async (u) => { if (await run('del', () => del(`/admin/staff/${u.id}`), 'Đã thu hồi quyền.')) load(); };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <section className={panel} aria-label="Danh sách nhân viên">
        <h2 className="mb-3 text-lg font-bold">Tài khoản được soát vé ({rows?.length ?? 0})</h2>
        <ul className="flex flex-col divide-y divide-neutral-200 dark:divide-night-line">
          {rows?.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{u.full_name}</p>
                <p className="text-xs text-muted dark:text-muted-night">{u.email} · {u.role === 'admin' ? 'Quản trị viên' : 'Nhân viên soát vé'} · đã soát {u.checked_in} vé</p>
              </div>
              {u.role === 'staff' && <ConfirmDelete label="Thu hồi" onConfirm={() => revoke(u)} />}
            </li>
          ))}
        </ul>
      </section>
      <form onSubmit={add} className={`${panel} flex flex-col gap-4 xl:self-start`} aria-label="Cấp quyền soát vé">
        <h2 className="text-lg font-bold">Cấp quyền soát vé</h2>
        <p className="text-sm text-muted dark:text-muted-night">
          Nhân viên tự đăng ký tài khoản OTICKET trước, rồi bạn nhập email của họ ở đây. Họ sẽ thấy mục <b>Soát vé</b> trong menu,
          mở trên điện thoại để quét mã QR của khách ở cổng.
        </p>
        <Field label="Email tài khoản"><input type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} required /></Field>
        <Notice msg={msg} />
        <div><button type="submit" disabled={busy} className={small}>{busy === 'add' ? 'Đang cấp…' : 'Cấp quyền'}</button></div>
      </form>
    </div>
  );
}
