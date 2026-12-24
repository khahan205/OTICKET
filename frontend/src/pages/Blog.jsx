import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import BlogCard, { BLOG_LABEL, BlogBody, BlogCover } from '../components/BlogCard.jsx';
import EventCard from '../components/EventCard.jsx';
import Icon from '../components/Icon.jsx';
import { formatDate } from '../format.js';
import { tx } from '../i18n.jsx';

export const pill = (on) => `h-10 shrink-0 rounded-full px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-brand ${
  on ? 'bg-brand text-ink' : 'border border-neutral-300 hover:bg-neutral-100 dark:border-night-line dark:hover:bg-night-surface'}`;

export function BlogList() {
  const [params, setParams] = useSearchParams();
  const category = params.get('chuyen-muc') || '';
  const [page, setPage] = useState(1);
  const [data, setData] = useState({ items: [], has_more: false, loading: true, error: '' });

  useEffect(() => { setPage(1); }, [category]);
  useEffect(() => {
    let cancelled = false;
    api('/blog', { category, page, limit: 10 })
      .then((d) => !cancelled && setData((s) => ({ items: page === 1 ? d.items : [...s.items, ...d.items], has_more: d.has_more, loading: false, error: '' })))
      .catch((e) => !cancelled && setData((s) => ({ ...s, loading: false, error: e.message })));
    return () => { cancelled = true; };
  }, [category, page]);

  const [first, ...rest] = data.items;
  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-3xl font-extrabold">Blog</h1>
      <div className="no-scrollbar flex gap-2 overflow-x-auto" role="group" aria-label={tx('Chuyên mục')}>
        <button type="button" aria-pressed={!category} onClick={() => setParams({})} className={pill(!category)}>{tx('Tất cả')}</button>
        {Object.entries(BLOG_LABEL).map(([code, label]) => (
          <button key={code} type="button" aria-pressed={category === code} onClick={() => setParams({ 'chuyen-muc': code })} className={pill(category === code)}>{label}</button>
        ))}
      </div>
      {data.error && <p role="alert" className="text-sm">{data.error}</p>}
      {!data.loading && !data.items.length && <p className="text-base text-muted dark:text-muted-night">{tx('Chưa có bài viết nào.')}</p>}
      {first && <BlogCard post={first} featured />}
      <div className="flex flex-col divide-y divide-neutral-200 dark:divide-night-line">
        {rest.map((p) => <div key={p.id} className="py-5"><BlogCard post={p} /></div>)}
      </div>
      {data.has_more && (
        <button type="button" onClick={() => setPage((n) => n + 1)} className="mx-auto h-12 rounded-xl border border-neutral-300 px-6 text-sm font-semibold dark:border-night-line">
          {tx('Xem thêm bài viết')}
        </button>
      )}
    </div>
  );
}

export function BlogPost() {
  const { slug } = useParams();
  const [post, setPost] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setPost(null);
    api(`/blog/${slug}`).then(setPost).catch((e) => setError(e.message));
    window.scrollTo(0, 0);
  }, [slug]);

  if (error) return <p role="alert" className="text-base">{error}. <Link to="/blog" className="underline">{tx('Về Blog')}</Link></p>;
  if (!post) return <p className="text-sm text-muted dark:text-muted-night">{tx('Đang tải…')}</p>;
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-6">
      <Link to="/blog" className="flex items-center gap-1 self-start text-sm font-semibold underline"><Icon name="left" className="h-5 w-5" /> Blog</Link>
      <div>
        <Link to={`/blog?chuyen-muc=${post.category}`} className="text-sm font-semibold text-[#007A33] dark:text-brand-soft">{BLOG_LABEL[post.category]}</Link>
        <h1 className="mt-2 text-3xl font-extrabold leading-tight md:text-4xl">{post.title}</h1>
        <p className="mt-2 text-sm text-muted dark:text-muted-night">{post.author} · {formatDate(post.published_at)}</p>
      </div>
      <BlogCover post={post} big className="aspect-video w-full" />
      {post.excerpt && <p className="text-lg font-semibold leading-8">{post.excerpt}</p>}
      <BlogBody text={post.body} />
      {post.event && (
        <section aria-labelledby="su-kien-lien-quan" className="rounded-2xl border border-neutral-200 p-5 dark:border-night-line">
          <h2 id="su-kien-lien-quan" className="mb-4 text-lg font-bold">{tx('Sự kiện được nhắc tới')}</h2>
          <div className="max-w-sm"><EventCard event={post.event} compact wide /></div>
        </section>
      )}
      {post.related.length > 0 && (
        <section aria-labelledby="bai-lien-quan">
          <h2 id="bai-lien-quan" className="mb-4 text-lg font-bold">{tx('Bài viết khác')}</h2>
          <div className="flex flex-col gap-5">{post.related.map((p) => <BlogCard key={p.id} post={p} />)}</div>
        </section>
      )}
    </article>
  );
}
