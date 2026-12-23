import { Router } from 'express';
import { pool } from '../db.js';
import { HttpError, handle } from '../http.js';
import { CARD_COLUMNS, FROM, card } from './events.js';

const router = Router();

export const BLOG_CATEGORIES = [
  { code: 'news', label: 'Tin tức' },
  { code: 'tips', label: 'Mẹo mua vé' },
  { code: 'deals', label: 'Ưu đãi' },
  { code: 'recap', label: 'Nhìn lại' },
];
const LIST_COLUMNS = 'b.id, b.slug, b.title, b.category, b.excerpt, b.cover_url, b.author, b.published_at, b.event_id';
const PUBLISHED = "b.status = 'published' AND b.published_at <= NOW()";

// GET /api/blog?category=&page= -> published posts (without body)
router.get('/blog', handle(async (req, res) => {
  const cat = BLOG_CATEGORIES.some((c) => c.code === req.query.category) ? req.query.category : null;
  const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 12));
  const page = Math.max(1, Number(req.query.page) || 1);
  const [items] = await pool.query(
    `SELECT ${LIST_COLUMNS} FROM blog_posts b WHERE ${PUBLISHED} ${cat ? 'AND b.category = ?' : ''}
     ORDER BY b.published_at DESC LIMIT ? OFFSET ?`, [...(cat ? [cat] : []), limit + 1, (page - 1) * limit]);
  res.json({ categories: BLOG_CATEGORIES, page, has_more: items.length > limit, items: items.slice(0, limit) });
}));

// GET /api/blog/:slug -> post + related event + posts in the same category
router.get('/blog/:slug', handle(async (req, res) => {
  const [[post]] = await pool.query(
    `SELECT ${LIST_COLUMNS}, b.body FROM blog_posts b WHERE b.slug = ? AND ${PUBLISHED}`, [req.params.slug]);
  if (!post) throw new HttpError(404, 'Không tìm thấy bài viết');
  let event = null;
  if (post.event_id) {
    const [[e]] = await pool.query(`SELECT ${CARD_COLUMNS} ${FROM} WHERE e.id = ?`, [post.event_id]);
    if (e) event = card(e);
  }
  const [related] = await pool.query(
    `SELECT ${LIST_COLUMNS} FROM blog_posts b WHERE ${PUBLISHED} AND b.id <> ?
     ORDER BY (b.category = ?) DESC, b.published_at DESC LIMIT 3`, [post.id, post.category]);
  res.json({ ...post, event, related });
}));

export default router;
