import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const allowedOrigin = new URL(env.CLIENT_URL).origin;

function requestOrigin(req) {
  const origin = req.get('origin');
  if (origin && origin !== 'null') return origin;
  const referer = req.get('referer');
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

/**
 * CSRF defence in depth (alongside SameSite=Lax cookies): state-changing
 * requests must come from the client origin. Requests with no Origin/Referer
 * are rejected too, since browsers send one on cross-site unsafe requests.
 */
export function originCheck(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (requestOrigin(req) !== allowedOrigin) {
    throw new AppError('Request origin is not allowed', { status: 403, code: 'FORBIDDEN_ORIGIN' });
  }
  next();
}
