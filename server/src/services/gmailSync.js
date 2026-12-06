import pLimit from 'p-limit';
import { env, isTest } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { Application } from '../models/Application.js';
import { ProcessedEmail } from '../models/ProcessedEmail.js';
import { StatusEvent } from '../models/StatusEvent.js';
import { User } from '../models/User.js';
import { applyJobEmail } from './applicationMatcher.js';
import { decrypt } from './crypto.js';
import {
  CLIENT_MISMATCH_MESSAGE,
  GmailApiDisabledError,
  GmailAuthError,
  GmailClientMismatchError,
  createGmailClient,
} from './gmailClient.js';
import { isUnread, parseGmailMessage } from './gmailParser.js';
import { createRuleClassifier } from './ruleClassifier.js';

export const SEARCH_TERMS =
  '("thank you for applying" OR "thanks for applying" OR "application received" OR "we received your application" OR "your application" OR "application status" OR "unfortunately" OR "interview" OR "offer letter" OR "assessment")';

const EXCLUDE = '-category:promotions -category:social';

/** Incremental syncs re-read a small overlap to tolerate clock skew; duplicates are skipped. */
const INCREMENTAL_OVERLAP_MS = 60 * 60 * 1000;
export const LOCK_TTL_MS = 30 * 60 * 1000;

/** Most flagged applications re-checked against Gmail's read state per sync. */
export const REVIEW_CHECK_LIMIT = 200;

function log(...args) {
  if (!isTest) console.log('[sync]', ...args);
}

/** Errors about the whole Gmail connection: stop the sync instead of skipping one message. */
const isConnectionError = (err) =>
  err instanceof GmailAuthError || err instanceof GmailApiDisabledError || err instanceof GmailClientMismatchError;

/**
 * Clears Needs review on applications whose linked Gmail emails have all been
 * read in Gmail since. Checks newest first and stops at the first unread one.
 * A failed check (deleted email, transient error) leaves the flag as it is.
 */
async function clearReviewForReadEmails(gmail, userId, limit) {
  const flagged = await Application.find({ userId, needsReview: true })
    .sort({ _id: 1 })
    .limit(REVIEW_CHECK_LIMIT)
    .select('_id')
    .lean();
  if (!flagged.length) return 0;

  const events = await StatusEvent.find({
    userId,
    applicationId: { $in: flagged.map((a) => a._id) },
    source: 'gmail',
    gmailMessageId: { $ne: null },
  })
    .sort({ date: -1, _id: -1 })
    .select('applicationId gmailMessageId')
    .lean();
  const emailsByApp = new Map();
  for (const e of events) {
    const key = e.applicationId.toString();
    if (!emailsByApp.has(key)) emailsByApp.set(key, []);
    emailsByApp.get(key).push(e.gmailMessageId);
  }

  /** True when the message is read; false when unread or it couldn't be checked. */
  const isRead = (messageId) =>
    limit(async () => {
      try {
        return !isUnread(await gmail.getMessageLabels(messageId));
      } catch (err) {
        if (isConnectionError(err)) throw err;
        log(`could not check read state of ${messageId}:`, err.message);
        return false;
      }
    });

  // Applications with no linked Gmail email are left alone.
  const results = await Promise.all(
    [...emailsByApp].map(async ([applicationId, messageIds]) => {
      for (const id of messageIds) {
        if (!(await isRead(id))) return null;
      }
      return applicationId;
    }),
  );
  const ids = results.filter(Boolean);
  if (!ids.length) return 0;

  // No timestamps: clearing a flag isn't activity, and matching relies on updatedAt.
  const { modifiedCount } = await Application.updateMany(
    { _id: { $in: ids }, userId, needsReview: true },
    { $set: { needsReview: false } },
    { timestamps: false },
  );
  return modifiedCount;
}

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof GmailAuthError) {
    return new AppError('Gmail access expired or was revoked. Reconnect Gmail in Settings.', {
      status: 409,
      code: 'GMAIL_REAUTH_REQUIRED',
    });
  }
  if (err instanceof GmailClientMismatchError) {
    return new AppError(CLIENT_MISMATCH_MESSAGE, { status: 503, code: 'GMAIL_CLIENT_MISMATCH' });
  }
  if (err instanceof GmailApiDisabledError) {
    return new AppError(
      'The Gmail API is not enabled in your Google Cloud project. Enable it under APIs & Services → Library → Gmail API, wait a few minutes, then sync again.',
      { status: 503, code: 'GMAIL_API_DISABLED' },
    );
  }
  return new AppError('Gmail sync failed. Please try again later.', { status: 502, code: 'SYNC_FAILED' });
}

async function processedIdSet(userId, ids) {
  const seen = new Set();
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await ProcessedEmail.find({ userId, gmailMessageId: { $in: ids.slice(i, i + 1000) } })
      .select('gmailMessageId')
      .lean();
    for (const row of rows) seen.add(row.gmailMessageId);
  }
  return seen;
}

function recordProcessed(userId, gmailMessageId, result) {
  return ProcessedEmail.updateOne(
    { userId, gmailMessageId },
    { $setOnInsert: { result, processedAt: new Date() } },
    { upsert: true },
  );
}

/**
 * @param {object} deps Injectable for tests.
 * @param {(refreshToken: string) => {listMessageIds: Function, getMessage: Function}} [deps.createGmail]
 * @param {{classify: Function}} [deps.classifier]
 */
export function createGmailSync({
  createGmail = createGmailClient,
  classifier,
  historyDays = env.SYNC_HISTORY_DAYS,
  concurrency = 5,
  now = () => new Date(),
} = {}) {
  // Emails are classified by the keyword rules (ruleClassifier.js); tests inject a fake.
  const emailClassifier = classifier ?? createRuleClassifier();

  function buildQuery(lastSyncedAt) {
    const window = lastSyncedAt
      ? `after:${Math.floor((new Date(lastSyncedAt).getTime() - INCREMENTAL_OVERLAP_MS) / 1000)}`
      : `newer_than:${historyDays}d`;
    return `${SEARCH_TERMS} ${window} ${EXCLUDE}`;
  }

  /** Atomic lock: only one sync per user; a lock older than LOCK_TTL_MS is considered abandoned. */
  async function acquireLock(userId, startedAt) {
    return User.findOneAndUpdate(
      {
        _id: userId,
        gmailConnected: true,
        encryptedRefreshToken: { $exists: true },
        $or: [{ syncInProgress: { $ne: true } }, { syncLockedAt: { $lt: new Date(startedAt.getTime() - LOCK_TTL_MS) } }],
      },
      { $set: { syncInProgress: true, syncLockedAt: startedAt } },
      { returnDocument: 'after' },
    ).select('+encryptedRefreshToken');
  }

  async function syncUser(userId, { trigger = 'manual' } = {}) {
    const startedAt = now();
    const user = await acquireLock(userId, startedAt);
    if (!user) {
      const existing = await User.findById(userId).lean();
      if (!existing) throw new AppError('User not found', { status: 404, code: 'NOT_FOUND' });
      if (!existing.gmailConnected) {
        throw new AppError('Connect Gmail before syncing.', { status: 409, code: 'GMAIL_NOT_CONNECTED' });
      }
      throw new AppError('A sync is already running for this account.', { status: 409, code: 'SYNC_IN_PROGRESS' });
    }

    const stats = { scanned: 0, newEmails: 0, created: 0, updated: 0, skipped: 0, errors: 0 };
    let retryableFailures = 0;
    let fatal = null;

    try {
      const gmail = createGmail(decrypt(user.encryptedRefreshToken));
      // At most `concurrency` Gmail requests in flight, for the read-state check and the fetches.
      const limit = pLimit(concurrency);

      const cleared = await clearReviewForReadEmails(gmail, user._id, limit);
      if (cleared) log(`cleared needs-review on ${cleared} application(s) read in Gmail`);

      const ids = [...new Set(await gmail.listMessageIds(buildQuery(user.lastSyncedAt)))];
      stats.scanned = ids.length;

      const seen = await processedIdSet(user._id, ids);
      const fresh = ids.filter((id) => !seen.has(id));
      stats.newEmails = fresh.length;

      // Fetch + classify.
      const outcomes = await Promise.all(
        fresh.map((id) =>
          limit(async () => {
            let email;
            try {
              email = parseGmailMessage(await gmail.getMessage(id));
            } catch (err) {
              if (isConnectionError(err)) throw err;
              return { id, kind: 'retry', err };
            }
            try {
              return { id, email, kind: 'ok', result: await emailClassifier.classify(email) };
            } catch (err) {
              // Classification is deterministic: retrying would fail the same way.
              return { id, email, kind: 'invalid', err };
            }
          }),
        ),
      );

      // Apply oldest first so statuses progress in the order the emails arrived.
      outcomes.sort((a, b) => (a.email?.date?.getTime() ?? 0) - (b.email?.date?.getTime() ?? 0));

      for (const outcome of outcomes) {
        if (outcome.kind === 'retry') {
          // Not recorded: the message will be picked up again by the next sync.
          stats.errors += 1;
          retryableFailures += 1;
          log(`message ${outcome.id} will be retried:`, outcome.err?.message);
          continue;
        }
        if (outcome.kind === 'invalid') {
          stats.errors += 1;
          log(`message ${outcome.id} could not be classified:`, outcome.err.message);
          await recordProcessed(user._id, outcome.id, 'error');
          continue;
        }
        if (!outcome.result.is_job_application) {
          stats.skipped += 1;
          await recordProcessed(user._id, outcome.id, 'not_job');
          continue;
        }
        try {
          const applied = await applyJobEmail(user._id, outcome.email, outcome.result);
          if (applied === 'created') stats.created += 1;
          else if (applied === 'updated') stats.updated += 1;
          else stats.skipped += 1;
          await recordProcessed(user._id, outcome.id, 'job');
        } catch (err) {
          stats.errors += 1;
          retryableFailures += 1;
          log(`message ${outcome.id} could not be saved:`, err.message);
        }
      }
    } catch (err) {
      fatal = err;
      log(`sync for user ${userId} failed:`, err.message);
    } finally {
      const set = {
        syncInProgress: false,
        syncLockedAt: null,
        lastSyncResult: {
          ...stats,
          error: fatal ? toAppError(fatal).message : null,
          trigger,
          startedAt,
          finishedAt: now(),
        },
      };
      // Only move the incremental window forward when nothing needs a retry;
      // otherwise the next sync rescans the same window (processed ids are skipped).
      if (!fatal && retryableFailures === 0) set.lastSyncedAt = startedAt;
      const update = { $set: set };
      if (fatal instanceof GmailAuthError) {
        set.gmailConnected = false;
        update.$unset = { encryptedRefreshToken: 1 };
      }
      await User.updateOne({ _id: user._id }, update);
    }

    if (fatal) throw toAppError(fatal);
    log(`user ${userId} (${trigger}, classifier: ${emailClassifier.model}):`, JSON.stringify(stats));
    return stats;
  }

  /** Scheduled run: every connected user, one at a time; one failure never stops the rest. */
  async function syncAllUsers() {
    const users = await User.find({ gmailConnected: true }).select('_id').lean();
    const summary = { users: users.length, succeeded: 0, failed: 0 };
    for (const { _id } of users) {
      try {
        await syncUser(_id, { trigger: 'scheduled' });
        summary.succeeded += 1;
      } catch (err) {
        summary.failed += 1;
        if (err.code !== 'SYNC_IN_PROGRESS') log(`scheduled sync failed for ${_id}:`, err.message);
      }
    }
    return summary;
  }

  return { buildQuery, syncUser, syncAllUsers };
}
