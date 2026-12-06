import { AppError } from '../middleware/errorHandler.js';
import { Application } from '../models/Application.js';
import { StatusEvent } from '../models/StatusEvent.js';
import { User } from '../models/User.js';
import { decrypt } from './crypto.js';
import {
  CLIENT_MISMATCH_MESSAGE,
  GmailApiDisabledError,
  GmailAuthError,
  GmailClientMismatchError,
  GmailMessageNotFoundError,
  createGmailClient,
} from './gmailClient.js';
import { toEmailView } from './gmailParser.js';

const notFound = (what) => new AppError(`${what} not found`, { status: 404, code: 'NOT_FOUND' });

/** Link that opens the message in Gmail's web UI, in the connected account. */
export function gmailWebUrl(email, messageId) {
  return `https://mail.google.com/mail/?authuser=${encodeURIComponent(email)}#all/${encodeURIComponent(messageId)}`;
}

/**
 * Fetches the full email behind one Gmail timeline event, live from Gmail.
 * Only messages already linked to the user's own application can be read, and
 * nothing fetched here is stored.
 * @param {object} deps Injectable for tests.
 */
export function createEmailViewer({ createGmail = createGmailClient } = {}) {
  async function getEventEmail(userId, applicationId, eventId) {
    if (!(await Application.exists({ _id: applicationId, userId }))) throw notFound('Application');
    const event = await StatusEvent.findOne({ _id: eventId, applicationId, userId }).lean();
    if (!event) throw notFound('Event');
    if (event.source !== 'gmail' || !event.gmailMessageId) {
      throw new AppError('This timeline entry has no email.', { status: 400, code: 'NO_EMAIL' });
    }

    const user = await User.findById(userId).select('+encryptedRefreshToken');
    if (!user?.gmailConnected || !user.encryptedRefreshToken) {
      throw new AppError('Connect Gmail in Settings to view this email.', { status: 409, code: 'GMAIL_NOT_CONNECTED' });
    }

    let message;
    try {
      message = await createGmail(decrypt(user.encryptedRefreshToken)).getMessage(event.gmailMessageId);
    } catch (err) {
      if (err instanceof GmailAuthError) {
        // Same as a sync: the stored token is useless, so drop it and ask for a reconnect.
        await User.updateOne({ _id: userId }, { $set: { gmailConnected: false }, $unset: { encryptedRefreshToken: 1 } });
        throw new AppError('Gmail access expired or was revoked. Reconnect Gmail in Settings.', {
          status: 409,
          code: 'GMAIL_REAUTH_REQUIRED',
        });
      }
      if (err instanceof GmailClientMismatchError) {
        // Not a revoked token: it belongs to another server's OAuth client, so keep it.
        throw new AppError(CLIENT_MISMATCH_MESSAGE, { status: 503, code: 'GMAIL_CLIENT_MISMATCH' });
      }
      if (err instanceof GmailMessageNotFoundError) {
        throw new AppError('This email is no longer in your Gmail.', { status: 404, code: 'EMAIL_NOT_FOUND' });
      }
      if (err instanceof GmailApiDisabledError) {
        throw new AppError(
          'The Gmail API is not enabled in your Google Cloud project. Enable it under APIs & Services → Library → Gmail API, wait a few minutes, then try again.',
          { status: 503, code: 'GMAIL_API_DISABLED' },
        );
      }
      const failure = new AppError('Could not load this email from Gmail. Please try again later.', {
        status: 502,
        code: 'GMAIL_FETCH_FAILED',
      });
      // Logged by the error handler (never sent to the client), so the real cause is visible.
      failure.cause = err;
      throw failure;
    }

    return { ...toEmailView(message), gmailUrl: gmailWebUrl(user.email, event.gmailMessageId) };
  }

  return { getEventEmail };
}
