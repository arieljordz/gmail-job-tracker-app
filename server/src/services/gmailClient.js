import { auth, gmail as gmailApi } from '@googleapis/gmail';
import { env } from '../config/env.js';
import { statusOf, withRetry } from './retry.js';

/** The refresh token is no longer valid (revoked, expired, or password changed). */
export class GmailAuthError extends Error {
  constructor(message = 'Gmail access was revoked or expired') {
    super(message);
    this.name = 'GmailAuthError';
  }
}

/** The Gmail API is turned off in the Google Cloud project that owns the OAuth client. */
export class GmailApiDisabledError extends Error {
  constructor(message = 'The Gmail API is not enabled in the Google Cloud project') {
    super(message);
    this.name = 'GmailApiDisabledError';
  }
}

/** The message no longer exists in the user's mailbox (deleted, or never visible to this account). */
export class GmailMessageNotFoundError extends Error {
  constructor(message = 'The Gmail message was not found') {
    super(message);
    this.name = 'GmailMessageNotFoundError';
  }
}

function isApiDisabled(err) {
  const reasons = (err?.errors ?? err?.response?.data?.error?.errors ?? []).map((e) => e?.reason);
  return (
    reasons.includes('accessNotConfigured') ||
    /has not been used in project|API .*is disabled|SERVICE_DISABLED/i.test(err?.message ?? '')
  );
}

function isInvalidGrant(err) {
  const data = err?.response?.data;
  return data?.error === 'invalid_grant' || /invalid_grant/i.test(err?.message ?? '');
}

async function call(fn) {
  try {
    return await withRetry(fn);
  } catch (err) {
    if (isInvalidGrant(err)) throw new GmailAuthError();
    if (isApiDisabled(err)) throw new GmailApiDisabledError(err.message);
    if (statusOf(err) === 404) throw new GmailMessageNotFoundError();
    throw err;
  }
}

/**
 * Read-only Gmail access for one user. Uses Google's standalone Gmail client
 * (@googleapis/gmail) rather than the full `googleapis` bundle, which takes
 * ~30s to load because it includes every Google API.
 */
export function createGmailClient(refreshToken) {
  const oauth = new auth.OAuth2({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI,
  });
  oauth.setCredentials({ refresh_token: refreshToken });
  const gmail = gmailApi({ version: 'v1', auth: oauth });

  return {
    /** All message ids matching the query, across every result page. */
    async listMessageIds(query) {
      const ids = [];
      let pageToken;
      do {
        const { data } = await call(() =>
          gmail.users.messages.list({ userId: 'me', q: query, maxResults: 500, pageToken }),
        );
        for (const m of data.messages ?? []) ids.push(m.id);
        pageToken = data.nextPageToken ?? undefined;
      } while (pageToken);
      return ids;
    },

    async getMessage(id) {
      const { data } = await call(() => gmail.users.messages.get({ userId: 'me', id, format: 'full' }));
      return data;
    },
  };
}
