import { Router } from 'express';
import { requireAuth } from '../middleware/requireAuth.js';
import { createLimiter } from '../middleware/rateLimit.js';

export function createSyncRouter({ gmailSync, limits }) {
  const router = Router();
  router.use(requireAuth);

  /** POST /api/sync/gmail: run a sync now and return its counts. */
  router.post('/gmail', createLimiter({ limit: limits.sync }), async (req, res) => {
    const { scanned, newEmails, created, updated, skipped, errors } = await gmailSync.syncUser(req.user._id, {
      trigger: 'manual',
    });
    res.json({ scanned, newEmails, created, updated, skipped, errors });
  });

  /** GET /api/sync/status: last sync time and result. */
  router.get('/status', (req, res) => {
    const u = req.user;
    res.json({
      gmailConnected: u.gmailConnected,
      syncInProgress: u.syncInProgress,
      lastSyncedAt: u.lastSyncedAt,
      lastSyncResult: u.lastSyncResult ?? null,
    });
  });

  return router;
}
