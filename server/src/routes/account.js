import { Router } from 'express';
import { createLimiter } from '../middleware/rateLimit.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { validate } from '../middleware/validate.js';
import { deleteAccountBody, updateSettingsBody } from '../schemas/account.js';
import { deleteAccount, updateSettings } from '../services/accountService.js';
import { clearSessionCookie } from '../services/session.js';

export function createAccountRouter({ googleAuth, limits }) {
  const router = Router();
  router.use(requireAuth);

  /** PATCH /api/account/settings: { followUpDays } */
  router.patch('/settings', validate({ body: updateSettingsBody }), async (req, res) => {
    res.json({ user: await updateSettings(req.user._id, req.valid.body) });
  });

  /** DELETE /api/account: { confirm: "DELETE" }. Revokes Google access and erases all of the user's data. */
  router.delete('/', createLimiter({ limit: limits.auth }), validate({ body: deleteAccountBody }), async (req, res) => {
    await deleteAccount(req.user._id, { googleAuth });
    clearSessionCookie(res);
    res.status(204).end();
  });

  return router;
}
