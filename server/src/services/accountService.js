import { isTest } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { Application } from '../models/Application.js';
import { ProcessedEmail } from '../models/ProcessedEmail.js';
import { StatusEvent } from '../models/StatusEvent.js';
import { User } from '../models/User.js';
import { decrypt } from './crypto.js';
import { LOCK_TTL_MS } from './gmailSync.js';

export async function updateSettings(userId, { followUpDays }) {
  const user = await User.findOneAndUpdate(
    { _id: userId },
    { $set: { 'settings.followUpDays': followUpDays } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!user) throw new AppError('User not found', { status: 404, code: 'NOT_FOUND' });
  return user.toPublic();
}

/**
 * Revokes the Google token and deletes every document belonging to the user.
 *
 * The user's sync lock is taken first (atomically) and Gmail is marked
 * disconnected, so neither a manual nor a scheduled sync can recreate
 * applications while the data is being removed.
 */
export async function deleteAccount(userId, { googleAuth, now = new Date() }) {
  const user = await User.findOneAndUpdate(
    {
      _id: userId,
      $or: [{ syncInProgress: { $ne: true } }, { syncLockedAt: { $lt: new Date(now.getTime() - LOCK_TTL_MS) } }],
    },
    { $set: { syncInProgress: true, syncLockedAt: now, gmailConnected: false } },
    { returnDocument: 'after' },
  ).select('+encryptedRefreshToken');

  if (!user) {
    if (await User.exists({ _id: userId })) {
      throw new AppError('A Gmail sync is running. Try again in a minute.', { status: 409, code: 'SYNC_IN_PROGRESS' });
    }
    throw new AppError('User not found', { status: 404, code: 'NOT_FOUND' });
  }

  if (user.encryptedRefreshToken) {
    try {
      await googleAuth.revokeToken(decrypt(user.encryptedRefreshToken));
    } catch (err) {
      // Already revoked or expired at Google: our copy is deleted below either way.
      if (!isTest) console.error('[account] token revocation failed:', err?.message ?? err);
    }
  }

  const [events, applications, emails] = await Promise.all([
    StatusEvent.deleteMany({ userId }),
    Application.deleteMany({ userId }),
    ProcessedEmail.deleteMany({ userId }),
  ]);
  await User.deleteOne({ _id: userId });

  return {
    applications: applications.deletedCount,
    statusEvents: events.deletedCount,
    processedEmails: emails.deletedCount,
  };
}
