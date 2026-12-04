import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

/**
 * The app's own session: a short HS256 JWT in an httpOnly cookie. It carries
 * only the user id; Google tokens never leave the server.
 */
export const SESSION_COOKIE = 'session';
export const OAUTH_STATE_COOKIE = 'oauth_state';

const ISSUER = 'job-application-tracker';

function baseCookieOptions() {
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
  };
}

export function sessionCookieOptions() {
  return { ...baseCookieOptions(), path: '/', maxAge: env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000 };
}

export function oauthStateCookieOptions() {
  // Scoped to the OAuth routes (the callback path starts with this prefix).
  return { ...baseCookieOptions(), path: '/api/auth/google', maxAge: 10 * 60 * 1000 };
}

export function signSession(userId) {
  return jwt.sign({}, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: String(userId),
    issuer: ISSUER,
    expiresIn: `${env.SESSION_TTL_DAYS}d`,
  });
}

/** Returns the user id, or throws if the token is invalid/expired. */
export function verifySession(token) {
  const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'], issuer: ISSUER });
  if (!payload.sub) throw new Error('Session token has no subject');
  return payload.sub;
}

export function setSessionCookie(res, userId) {
  res.cookie(SESSION_COOKIE, signSession(userId), sessionCookieOptions());
}

export function clearSessionCookie(res) {
  const { maxAge: _maxAge, ...opts } = sessionCookieOptions();
  res.clearCookie(SESSION_COOKIE, opts);
}
