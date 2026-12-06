import { Router } from 'express';
import { z } from 'zod';
import { createLimiter } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid identifier');
const eventEmailParams = z.object({ id: objectId, eventId: objectId });

/** Full email behind a Gmail timeline event, mounted under /api/applications. */
export function createEmailRouter({ emailViewer, limits }) {
  const router = Router();
  router.use(requireAuth);

  // Keyed by user (requireAuth runs first), so one account can't burn the Gmail quota.
  const perUser = createLimiter({
    windowMs: 60 * 1000,
    limit: limits.emailView,
    keyGenerator: (req) => `user:${req.user._id}`,
  });

  router.get(
    '/:id/events/:eventId/email',
    perUser,
    validate({ params: eventEmailParams }),
    async (req, res) => {
      const { id, eventId } = req.valid.params;
      res.set('Cache-Control', 'no-store');
      res.json({ email: await emailViewer.getEventEmail(req.user._id, id, eventId) });
    },
  );

  return router;
}
