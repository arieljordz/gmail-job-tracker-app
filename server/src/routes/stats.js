import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { getStats } from '../services/statsService.js';

const router = Router();
router.use(requireAuth);

/** GET /api/stats: dashboard data for the signed-in user. */
router.get('/', async (req, res) => {
  res.json(await getStats(req.user._id, { followUpDays: req.user.settings?.followUpDays ?? 14 }));
});

export default router;
