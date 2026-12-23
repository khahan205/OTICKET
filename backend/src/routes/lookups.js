import { Router } from 'express';

const router = Router();

// Event categories (must match the category ENUM in the events table)
export const CATEGORIES = [
  { code: 'pop', label: 'Pop' },
  { code: 'rock', label: 'Rock' },
  { code: 'edm', label: 'EDM' },
  { code: 'hiphop', label: 'Hip hop' },
  { code: 'indie', label: 'Indie' },
  { code: 'classical', label: 'Cổ điển' },
  { code: 'jazz', label: 'Jazz' },
  { code: 'festival', label: 'Festival' },
  { code: 'other', label: 'Khác' },
];

router.get('/categories', (_req, res) => res.json(CATEGORIES));

export default router;
