import rateLimit from 'express-rate-limit';

/** Rate limiter that answers in the app's standard error shape. */
export function createLimiter({ windowMs = 15 * 60 * 1000, limit, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit,
    // Default key is the client IP; pass a keyGenerator to limit per user instead.
    ...(keyGenerator && { keyGenerator }),
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: { message: 'Too many requests, please try again later', code: 'RATE_LIMITED' },
      });
    },
  });
}
