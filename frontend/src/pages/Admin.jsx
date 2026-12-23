import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, del, post, put } from '../api.js';
import { useAuth } from '../auth.jsx';
import { BLOG_LABEL } from '../components/BlogCard.jsx';
import { ConfirmDelete, Field, area, input, panel } from '../components/adminUi.jsx';
import { btnOutline, btnPrimary } from '../components/ui.js';
import { EventAdmin, StaffAdmin } from './AdminEvents.jsx';
import { formatDate, formatPrice } from '../format.js';
import { pill } from './Blog.jsx';

// Shared layout: list on the left, edit form on the right
function Manager({ title, load, empty, toForm, save, remove, renderRow, renderForm }) {
  const [rows, setRows] = useState(null);
  const [form, setForm] = useState(null);   // null = not editing; {id?: ...} = editing / creating
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState(false);

  const reload = useCallback(() => load().then(setRows).catch((e) => setMsg({ kind: 'err', text: e.message })), [load]);
  useEffect(() => { reload(); }, [reload]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setMsg({ kind: '', text: '' });
    try {
      await save(form);
      setMsg({ kind: 'ok', text: 'Đã lưu.' });
      setForm(null);
      await reload();
    } catch (err) {
      setMsg({ kind: 'err', text: err.message });
    } finally {
      setBusy(false);
    }
  };
  const onRemove = async (row) => {
    setMsg({ kind: '', text: '' });
    try {
      const r = await remove(row);
      setMsg({ kind: 'ok', text: r?.deactivated ? 'Thẻ đã có thành viên nên được chuyển sang ngừng bán (không xóa).' : 'Đã xóa.' });
      if (form?.id === row.id) setForm(null);
      await reload();
    } catch (err) {
      setMsg({ kind: 'err', text: err.message });
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <section aria-label={`Danh sách ${title}`} className={panel}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title} ({rows?.length ?? 0})</h2>
          <button type="button" onClick={() => setForm(empty())} className={`${btnPrimary} h-11 px-4 text-sm`}>+ Tạo mới</button>
        </div>
        {msg.text && <p role={msg.kind === 'err' ? 'alert' : 'status'} className={`mb-3 rounded-xl border px-4 py-2 text-sm ${msg.kind === 'err' ? 'border-brand' : 'border-green-500'}`}>{msg.text}</p>}
        <ul className="flex flex-col divide-y divide-neutral-200 dark:divide-night-line">
          {rows?.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">{renderRow(r)}</div>
              <button type="button" onClick={() => setForm(toForm(r))} className="text-sm font-semibold underline">Sửa</button>
              <ConfirmDelete onConfirm={() => onRemove(r)} />
            </li>
          ))}
        </ul>
      </section>
      {form && (
        <form onSubmit={submit} className={`${panel} flex flex-col gap-4 xl:sticky xl:top-24 xl:self-start`} aria-label={form.id ? 'Sửa' : 'Tạo mới'}>
          <h2 className="text-lg font-bold">{form.id ? 'Sửa' : 'Tạo mới'}</h2>
          <div className="grid gap-4 sm:grid-cols-2">{renderForm(form, (patch) => setForm((f) => ({ ...f, ...patch })))}</div>
          <div className="flex gap-3">
            <button type="submit" disabled={busy} className={`${btnPrimary} h-12 disabled:opacity-50`}>{busy ? 'Đang lưu…' : 'Lưu'}</button>
            <button type="button" onClick={() => setForm(null)} className={`${btnOutline} h-12`}>Hủy</button>
          </div>
        </form>
      )}
    </div>
  );
}

function BlogAdmin({ options }) {
  const load = useCallback(() => api('/admin/blog'), []);
  return (
    <Manager
      title="Bài viết"
      load={load}
      empty={() => ({ title: '', slug: '', category: 'news', excerpt: '', body: '', cover_url: '', event_id: '', author: 'OTICKET', status: 'draft' })}
      toForm={(r) => ({ ...r, event_id: r.event_id ?? '', excerpt: r.excerpt ?? '', cover_url: r.cover_url ?? '' })}
      save={(f) => (f.id ? put(`/admin/blog/${f.id}`, f) : post('/admin/blog', f))}
      remove={(r) => del(`/admin/blog/${r.id}`)}
      renderRow={(r) => (
        <>
          <p className="truncate font-semibold">{r.title}</p>
          <p className="text-xs text-muted dark:text-muted-night">
            {BLOG_LABEL[r.category]} · {r.status === 'published' ? `Đã đăng ${formatDate(r.published_at)}` : 'Bản nháp'}
            {r.status === 'published' && <> · <Link to={`/blog/${r.slug}`} className="underline">Xem</Link></>}
          </p>
        </>
      )}
      renderForm={(f, set) => (
        <>
          <Field label="Tiêu đề" wide><input className={input} value={f.title} onChange={(e) => set({ title: e.target.value })} required minLength={5} maxLength={200} /></Field>
          <Field label="Slug (đường dẫn)" hint="Để trống thì tự tạo từ tiêu đề"><input className={input} value={f.slug} onChange={(e) => set({ slug: e.target.value })} /></Field>
          <Field label="Chuyên mục">
            <select className={input} value={f.category} onChange={(e) => set({ category: e.target.value })}>
              {options.blog_categories.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
            </select>
          </Field>
          <Field label="Tóm tắt" wide><textarea className={area} rows={2} maxLength={400} value={f.excerpt} onChange={(e) => set({ excerpt: e.target.value })} /></Field>
          <Field label="Nội dung" wide hint='Dòng trống để tách đoạn, "## " ở đầu dòng là tiêu đề nhỏ, "- " là gạch đầu dòng.'>
            <textarea className={area} rows={12} value={f.body} onChange={(e) => set({ body: e.target.value })} required />
          </Field>
          <Field label="Ảnh bìa (đường dẫn)" hint="Ví dụ /images/blog/ten-anh.jpg, để trống thì dùng nền màu"><input className={input} value={f.cover_url} onChange={(e) => set({ cover_url: e.target.value })} /></Field>
          <Field label="Sự kiện liên quan">
            <select className={input} value={f.event_id} onChange={(e) => set({ event_id: e.target.value })}>
              <option value="">Không có</option>
              {options.events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
            </select>
          </Field>
          <Field label="Tác giả"><input className={input} value={f.author} onChange={(e) => set({ author: e.target.value })} /></Field>
          <Field label="Trạng thái">
            <select className={input} value={f.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="draft">Bản nháp</option>
              <option value="published">Đăng ngay</option>
            </select>
          </Field>
        </>
      )}
    />
  );
}

function PlanAdmin({ options }) {
  const load = useCallback(() => api('/admin/plans'), []);
  return (
    <Manager
      title="Thẻ thành viên"
      load={load}
      empty={() => ({ name: '', slug: '', owner_name: '', organizer_id: '', artist_id: '', description: '', benefits: '', price: 299000,
        duration_months: 12, presale_hours: 24, cover_url: '', color: '#00C853', is_active: true, sort_order: 0 })}
      toForm={(r) => ({ ...r, organizer_id: r.organizer_id ?? '', artist_id: r.artist_id ?? '', description: r.description ?? '',
        cover_url: r.cover_url ?? '', benefits: r.benefits.join('\n') })}
      save={(f) => {
        const body = { ...f, price: Number(f.price), duration_months: Number(f.duration_months), presale_hours: Number(f.presale_hours), sort_order: Number(f.sort_order) };
        return f.id ? put(`/admin/plans/${f.id}`, body) : post('/admin/plans', body);
      }}
      remove={(r) => del(`/admin/plans/${r.id}`)}
      renderRow={(r) => (
        <>
          <p className="flex items-center gap-2 truncate font-semibold"><span className="h-3 w-3 shrink-0 rounded-full" style={{ background: r.color }} aria-hidden="true" />{r.name}</p>
          <p className="text-xs text-muted dark:text-muted-night">
            {formatPrice(r.price)} / {r.duration_months} tháng · mua sớm {r.presale_hours} giờ · {r.member_count} thành viên{!r.is_active && ' · NGỪNG BÁN'}
          </p>
        </>
      )}
      renderForm={(f, set) => (
        <>
          <Field label="Tên thẻ"><input className={input} value={f.name} onChange={(e) => set({ name: e.target.value })} required /></Field>
          <Field label="Slug (đường dẫn)" hint="Để trống thì tự tạo từ tên"><input className={input} value={f.slug} onChange={(e) => set({ slug: e.target.value })} /></Field>
          <Field label="Tên chủ thẻ" hint="Hiện trên mặt thẻ"><input className={input} value={f.owner_name} onChange={(e) => set({ owner_name: e.target.value })} required /></Field>
          <Field label="Màu thẻ"><input type="color" className="h-12 w-full rounded-xl" value={f.color} onChange={(e) => set({ color: e.target.value })} /></Field>
          <Field label="Ban tổ chức" hint="Thành viên mua sớm mọi sự kiện của ban tổ chức này">
            <select className={input} value={f.organizer_id} onChange={(e) => set({ organizer_id: e.target.value })}>
              <option value="">Không</option>
              {options.organizers.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </Field>
          <Field label="Nghệ sĩ" hint="Thành viên mua sớm mọi sự kiện có nghệ sĩ này">
            <select className={input} value={f.artist_id} onChange={(e) => set({ artist_id: e.target.value })}>
              <option value="">Không</option>
              {options.artists.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
          <Field label="Giá (đồng)"><input type="number" min={0} step={1000} className={input} value={f.price} onChange={(e) => set({ price: e.target.value })} required /></Field>
          <Field label="Thời hạn (tháng)"><input type="number" min={1} max={60} className={input} value={f.duration_months} onChange={(e) => set({ duration_months: e.target.value })} required /></Field>
          <Field label="Mua vé sớm (giờ)" hint="0 = không có quyền mua sớm"><input type="number" min={0} max={720} className={input} value={f.presale_hours} onChange={(e) => set({ presale_hours: e.target.value })} /></Field>
          <Field label="Thứ tự hiển thị"><input type="number" className={input} value={f.sort_order} onChange={(e) => set({ sort_order: e.target.value })} /></Field>
          <Field label="Mô tả" wide><textarea className={area} rows={2} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
          <Field label="Quyền lợi" wide hint="Mỗi dòng một quyền lợi"><textarea className={area} rows={4} value={f.benefits} onChange={(e) => set({ benefits: e.target.value })} /></Field>
          <Field label="Ảnh bìa (đường dẫn)"><input className={input} value={f.cover_url} onChange={(e) => set({ cover_url: e.target.value })} /></Field>
          <label className="flex items-center gap-3 self-end pb-3 text-sm font-semibold">
            <input type="checkbox" className="h-5 w-5 accent-[#00C853]" checked={Boolean(f.is_active)} onChange={(e) => set({ is_active: e.target.checked })} /> Đang mở bán
          </label>
        </>
      )}
    />
  );
}

const TABS = [['events', 'Sự kiện'], ['staff', 'Nhân viên soát vé'], ['blog', 'Blog'], ['plans', 'Thẻ thành viên']];

export default function Admin() {
  const { user } = useAuth();
  const [tab, setTab] = useState('events');
  const [options, setOptions] = useState(null);
  const [error, setError] = useState('');
  const isAdmin = user?.role === 'admin';
  useEffect(() => { if (isAdmin) api('/admin/options').then(setOptions).catch((e) => setError(e.message)); }, [isAdmin]);

  if (!isAdmin) {
    return (
      <div>
        <h1 className="text-2xl font-bold">Trang quản trị</h1>
        <p className="mt-3 text-base text-muted dark:text-muted-night">Chỉ tài khoản quản trị viên mới vào được trang này.</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-3xl font-extrabold">Quản trị</h1>
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={pill(tab === key)}>{label}</button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm">{error}</p>}
      {tab === 'events' && <EventAdmin />}
      {tab === 'staff' && <StaffAdmin />}
      {options && tab === 'blog' && <BlogAdmin options={options} />}
      {options && tab === 'plans' && <PlanAdmin options={options} />}
    </div>
  );
}
