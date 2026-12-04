import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env.js';

/**
 * Thin wrapper around Google's OAuth 2.0 client. Routes receive this object
 * via createApp({ googleAuth }) so tests can substitute a fake without network.
 */
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const GOOGLE_SCOPES = ['openid', 'email', 'profile', GMAIL_READONLY_SCOPE];

function client() {
  return new OAuth2Client({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI,
  });
}

export const googleAuth = {
  /** URL of Google's consent screen. `state` protects the callback against CSRF. */
  getAuthUrl(state) {
    return client().generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: GOOGLE_SCOPES,
      state,
    });
  },

  /** Exchanges the authorization code for tokens and verifies the ID token. */
  async exchangeCode(code) {
    const oauth = client();
    const { tokens } = await oauth.getToken(code);
    if (!tokens.id_token) throw new Error('Google did not return an ID token');

    const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();

    return {
      profile: {
        googleId: payload.sub,
        email: payload.email,
        emailVerified: payload.email_verified === true,
        name: payload.name ?? '',
        avatar: payload.picture ?? '',
      },
      refreshToken: tokens.refresh_token ?? null,
      grantedScopes: (tokens.scope ?? '').split(' ').filter(Boolean),
    };
  },

  /** Revokes a refresh (or access) token at Google. */
  async revokeToken(token) {
    await client().revokeToken(token);
  },
};
