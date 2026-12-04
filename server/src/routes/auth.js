import { Router } from 'express';
import { makeAuthController } from '../controllers/authController.js';
import { requireAuth } from '../middleware/requireAuth.js';
import { createLimiter } from '../middleware/rateLimit.js';

export function createAuthRouter({ googleAuth, limits }) {
  const router = Router();
  const auth = makeAuthController({ googleAuth });

  const strict = createLimiter({ limit: limits.auth });
  const relaxed = createLimiter({ limit: limits.session });

  router.get('/google', strict, auth.beginGoogle);
  router.get('/google/callback', strict, auth.googleCallback);
  router.get('/me', relaxed, requireAuth, auth.me);
  router.post('/logout', relaxed, auth.logout);
  router.delete('/gmail', strict, requireAuth, auth.disconnectGmail);

  return router;
}
