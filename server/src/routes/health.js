import { Router } from 'express';
import { dbState } from '../config/db.js';

const router = Router();

/** Liveness + database readiness. 503 when MongoDB is not connected. */
router.get('/', (_req, res) => {
  const db = dbState();
  const ok = db === 'connected';
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    db,
    uptime: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

export default router;
