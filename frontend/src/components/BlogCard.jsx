import { tmap } from '../i18n.jsx';
import { Link } from 'react-router-dom';
import { formatDate } from '../format.js';
import Img from './Img.jsx';

export const BLOG_LABEL = tmap({ news: 'Tin tức', tips: 'Mẹo mua vé', deals: 'Ưu đãi', recap: 'Nhìn lại' });

// Post cover image: the real image if there is one, otherwise a gradient background with the title
export function BlogCover({ post, className = '', big = false }) {
  return (
    <div className={`relative overflow-hidden rounded-2xl ${className}`}>
      <Img sources={[post.cover_url]} seed={post.slug} alt="" className="absolute inset-0 h-full w-full" />
      {!post.cover_url && (
        <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-black/60 to-transparent p-4">
          <span className="mb-1 self-start rounded-md bg-white/90 px-2 py-0.5 text-xs font-bold text-ink">{BLOG_LABEL[post.category]}</span>
          <span className={`line-clamp-3 font-extrabold uppercase leading-tight text-white ${big ? 'text-2xl' : 'text-sm'}`}>{post.title}</span>
        </div>
      )}
    </div>
  );
}

const cardBox = 'glow-hover rounded-2xl border border-neutral-200 bg-white focus-visible:outline-2 focus-visible:outline-brand dark:border-night-line dark:bg-night-surface';

// One row in the post list. featured: featured post (large image on the left, excerpt on the right)
export default function BlogCard({ post, featured = false }) {
  if (featured) {
    return (
      <Link to={`/blog/${post.slug}`} className={`${cardBox} group grid gap-5 p-2.5 md:grid-cols-2`}>
        <BlogCover post={post} big className="aspect-video w-full rounded-xl" />
        <div className="flex flex-col gap-3 p-2 md:justify-center md:p-4">
          <p className="text-sm font-semibold text-[#B00818] dark:text-brand-soft">{BLOG_LABEL[post.category]} · {formatDate(post.published_at)}</p>
          <h3 className="text-2xl font-semibold leading-snug tracking-[-0.02em] group-hover:underline md:text-3xl">{post.title}</h3>
          {post.excerpt && <p className="text-base leading-7 text-muted dark:text-muted-night">{post.excerpt}</p>}
        </div>
      </Link>
    );
  }
  return (
    <Link to={`/blog/${post.slug}`} className={`${cardBox} group flex h-full gap-4 p-2.5`}>
      <BlogCover post={post} className="aspect-video w-36 shrink-0 rounded-xl sm:w-52" />
      <div className="min-w-0 py-1 pr-1">
        <p className="text-xs font-semibold text-[#B00818] dark:text-brand-soft">{BLOG_LABEL[post.category]} · {formatDate(post.published_at)}</p>
        <h3 className="mt-1 line-clamp-2 text-base font-bold group-hover:underline">{post.title}</h3>
        {post.excerpt && <p className="mt-1 line-clamp-2 text-sm text-muted dark:text-muted-night">{post.excerpt}</p>}
      </div>
    </Link>
  );
}

// Render a post body: blank lines separate paragraphs, "## " is a subheading, "- " is a bullet. No raw HTML.
export function BlogBody({ text }) {
  const blocks = [];
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('- ')) {
      if (!list) { list = []; blocks.push({ type: 'ul', items: list }); }
      list.push(line.slice(2));
      continue;
    }
    list = null;
    if (!line) continue;
    if (line.startsWith('## ')) blocks.push({ type: 'h', text: line.slice(3) });
    else blocks.push({ type: 'p', text: line });
  }
  return (
    <div className="flex flex-col gap-4 text-base leading-8">
      {blocks.map((b, i) => {
        if (b.type === 'h') return <h2 key={i} className="mt-3 text-xl font-bold">{b.text}</h2>;
        if (b.type === 'ul') return <ul key={i} className="ml-6 list-disc space-y-1">{b.items.map((t, k) => <li key={k}>{t}</li>)}</ul>;
        return <p key={i} className="text-neutral-700 dark:text-neutral-300">{b.text}</p>;
      })}
    </div>
  );
}
