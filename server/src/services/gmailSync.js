import Anthropic from '@anthropic-ai/sdk';
import pLimit from 'p-limit';
import { env, isTest } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { ProcessedEmail } from '../models/ProcessedEmail.js';
import { User } from '../models/User.js';
import { applyJobEmail } from './applicationMatcher.js';
import { decrypt } from './crypto.js';
import { ClassificationError, createEmailClassifier } from './emailClassifier.js';
import { GmailAuthError, createGmailClient } from './gmailClient.js';
import { parseGmailMessage } from './gmailParser.js';
import { createRuleClassifier } from './ruleClassifier.js';

export const SEARCH_TERMS =
  '("thank you for applying" OR "thanks for applying" OR "application received" OR "we received your application" OR "your application" OR "application status" OR "unfortunately" OR "interview" OR "offer letter" OR "assessment")';

const EXCLUDE = '-category:promotions -category:social';

/** Incremental syncs re-read a small overlap to tolerate clock skew; duplicates are skipped. */
const INCREMENTAL_OVERLAP_MS = 60 * 60 * 1000;
export const LOCK_TTL_MS = 30 * 60 * 1000;

function log(...args) {
  if (!isTest) console.log('[sync]', ...args);
}

/** Errors that mean every Claude call will fail, so the sync should stop. */
function isFatalClaudeError(err) {
  return (
    err instanceof Anthropic.AuthenticationError ||
    err instanceof Anthropic.PermissionDeniedError ||
    err instanceof Anthropic.NotFoundError
  );
}

function toAppError(err) {
  if (err instanceof AppError) return err;
  if (err instanceof GmailAuthError) {
    return new AppError('Gmail access expired or was revoked. Reconnect Gmail in Settings.', {
      status: 409,
      code: 'GMAIL_REAUTH_REQUIRED',
    });
  }
  if (err instanceof Anthropic.NotFoundError) {
    return new AppError(`Claude model "${env.ANTHROPIC_MODEL}" is not available. Check ANTHROPIC_MODEL.`, {
      status: 503,
      code: 'ANTHROPIC_MODEL_UNAVAILABLE',
    });
  }
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
    return new AppError('The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.', {
      status: 503,
      code: 'ANTHROPIC_AUTH_FAILED',
    });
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
  let defaultClassifier;
  /** Claude when ANTHROPIC_API_KEY is set; otherwise the free keyword rules. */
  function getClassifier() {
    if (classifier) return classifier;
    defaultClassifier ??= env.ANTHROPIC_API_KEY ? createEmailClassifier() : createRuleClassifier();
    return defaultClassifier;
  }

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
      const claude = getClassifier();
      const gmail = createGmail(decrypt(user.encryptedRefreshToken));

      const ids = [...new Set(await gmail.listMessageIds(buildQuery(user.lastSyncedAt)))];
      stats.scanned = ids.length;

      const seen = await processedIdSet(user._id, ids);
      const fresh = ids.filter((id) => !seen.has(id));
      stats.newEmails = fresh.length;

      // Fetch + classify with at most `concurrency` messages (and Claude calls) in flight.
      const limit = pLimit(concurrency);
      const outcomes = await Promise.all(
        fresh.map((id) =>
          limit(async () => {
            let email;
            try {
              email = parseGmailMessage(await gmail.getMessage(id));
            } catch (err) {
              if (err instanceof GmailAuthError) throw err;
              return { id, kind: 'retry', err };
            }
            try {
              return { id, email, kind: 'ok', result: await claude.classify(email) };
            } catch (err) {
              if (err instanceof ClassificationError) return { id, email, kind: 'invalid', err };
              if (isFatalClaudeError(err)) throw err;
              return { id, email, kind: 'retry', err };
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
    log(`user ${userId} (${trigger}, classifier: ${getClassifier().model}):`, JSON.stringify(stats));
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
