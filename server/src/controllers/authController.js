import crypto from 'node:crypto';
import { AUTH_KEYS, env, isTest, missingEnv } from '../config/env.js';
import { User } from '../models/User.js';
import { encrypt, decrypt } from '../services/crypto.js';
import { GMAIL_READONLY_SCOPE } from '../services/googleAuth.js';
import {
  OAUTH_STATE_COOKIE,
  clearSessionCookie,
  oauthStateCookieOptions,
  setSessionCookie,
} from '../services/session.js';

const clientUrl = (path, params = {}) => {
  const url = new URL(path, env.CLIENT_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
};

function statesMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function logError(message, err) {
  if (!isTest) console.error(`[auth] ${message}:`, err?.message ?? err);
}

/** Handlers for /api/auth. `googleAuth` is injected so tests avoid the network. */
export function makeAuthController({ googleAuth }) {
  return {
    /** GET /api/auth/google: redirect to Google's consent screen. */
    beginGoogle(_req, res) {
      if (missingEnv(AUTH_KEYS).length) {
        return res.redirect(clientUrl('/login', { error: 'not_configured' }));
      }
      const state = crypto.randomBytes(32).toString('base64url');
      res.cookie(OAUTH_STATE_COOKIE, state, oauthStateCookieOptions());
      res.redirect(googleAuth.getAuthUrl(state));
    },

    /** GET /api/auth/google/callback: verify state, store encrypted token, start session. */
    async googleCallback(req, res) {
      const fail = (error) => res.redirect(clientUrl('/login', { error }));

      const expectedState = req.cookies?.[OAUTH_STATE_COOKIE];
      const { maxAge: _maxAge, ...stateCookieOpts } = oauthStateCookieOptions();
      res.clearCookie(OAUTH_STATE_COOKIE, stateCookieOpts);

      if (missingEnv(AUTH_KEYS).length) return fail('not_configured');
      if (typeof req.query.error === 'string') return fail('access_denied');
      if (!statesMatch(req.query.state, expectedState)) return fail('invalid_state');
      if (typeof req.query.code !== 'string' || !req.query.code) return fail('missing_code');

      let result;
      try {
        result = await googleAuth.exchangeCode(req.query.code);
      } catch (err) {
        logError('code exchange failed', err);
        return fail('oauth_failed');
      }

      const { profile, refreshToken, grantedScopes } = result;
      if (!profile?.googleId || !profile.email) return fail('oauth_failed');
      if (!profile.emailVerified) return fail('email_unverified');

      const update = { email: profile.email, name: profile.name, avatar: profile.avatar };
      const gmailGranted = grantedScopes.includes(GMAIL_READONLY_SCOPE);
      if (gmailGranted && refreshToken) {
        update.encryptedRefreshToken = encrypt(refreshToken);
        update.gmailConnected = true;
      }
      // If Gmail access was not granted, leave any previously stored token untouched.

      const user = await User.findOneAndUpdate(
        { googleId: profile.googleId },
        { $set: update, $setOnInsert: { googleId: profile.googleId } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true },
      );

      setSessionCookie(res, user._id);

      const params = {};
      if (!gmailGranted) params.gmail = 'denied';
      else if (!user.gmailConnected) params.gmail = 'no_refresh_token';
      res.redirect(clientUrl('/board', params));
    },

    /** GET /api/auth/me */
    me(req, res) {
      res.json({ user: req.user.toPublic() });
    },

    /** POST /api/auth/logout */
    logout(_req, res) {
      clearSessionCookie(res);
      res.status(204).end();
    },

    /** DELETE /api/auth/gmail: revoke the Google token and forget it. */
    async disconnectGmail(req, res) {
      const user = await User.findOne({ _id: req.user._id }).select('+encryptedRefreshToken');

      if (user?.encryptedRefreshToken) {
        try {
          await googleAuth.revokeToken(decrypt(user.encryptedRefreshToken));
        } catch (err) {
          // Already revoked/expired at Google, or a transient failure: we still
          // delete our copy so the app can no longer use it.
          logError('token revocation failed', err);
        }
      }

      const updated = await User.findOneAndUpdate(
        { _id: req.user._id },
        { $unset: { encryptedRefreshToken: 1 }, $set: { gmailConnected: false } },
        { returnDocument: 'after' },
      );
      res.json({ user: updated.toPublic() });
    },
  };
}
