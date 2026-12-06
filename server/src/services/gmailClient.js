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

/**
 * Google refused this server's OAuth client for the stored refresh token
 * (`unauthorized_client`): the token was issued to a different client, e.g. by
 * another deployment sharing the database. The token itself is still valid.
 */
export class GmailClientMismatchError extends Error {
  constructor(message = "The refresh token was issued to a different OAuth client than this server's") {
    super(message);
    this.name = 'GmailClientMismatchError';
  }
}

/** User-facing explanation, shared by the sync and the email viewer. */
export const CLIENT_MISMATCH_MESSAGE =
  "This server's Google OAuth client doesn't match the one Gmail was connected with. Every server that shares this database must use the same GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.";

function isUnauthorizedClient(err) {
  const data = err?.response?.data;
  return (
    data?.error === 'unauthorized_client' ||
    [err?.message, err?.cause?.message].some((m) => /unauthorized_client/i.test(m ?? ''))
  );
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

/** Maps a Google API error to one of the typed errors above, or returns it unchanged. */
export function toGmailError(err) {
  if (isInvalidGrant(err)) return new GmailAuthError();
  if (isUnauthorizedClient(err)) return new GmailClientMismatchError();
  if (isApiDisabled(err)) return new GmailApiDisabledError(err.message);
  if (statusOf(err) === 404) return new GmailMessageNotFoundError();
  return err;
}

async function call(fn) {
  try {
    return await withRetry(fn);
  } catch (err) {
    throw toGmailError(err);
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

    /** Labels and conversation id only (no headers or body). */
    async getMessageLabels(id) {
      const { data } = await call(() => gmail.users.messages.get({ userId: 'me', id, format: 'minimal' }));
      return { id: data.id, threadId: data.threadId, labelIds: data.labelIds ?? [] };
    },

    /** Every message in a conversation with its labels only: Gmail shows the conversation unread if any is. */
    async getThreadLabels(threadId) {
      const { data } = await call(() => gmail.users.threads.get({ userId: 'me', id: threadId, format: 'minimal' }));
      return {
        id: data.id,
        messages: (data.messages ?? []).map((m) => ({ id: m.id, labelIds: m.labelIds ?? [] })),
      };
    },
  };
}
