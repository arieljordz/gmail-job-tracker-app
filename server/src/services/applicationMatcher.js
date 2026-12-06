import { Application, CASE_INSENSITIVE } from '../models/Application.js';
import { StatusEvent } from '../models/StatusEvent.js';
import { CLOSED_STATUSES, rankOf } from './statusRank.js';

/**
 * Forward-only status progression.
 * - A status only changes when the incoming rank is strictly higher, so a late
 *   "thanks for applying" never moves an Interview back, and a status the user
 *   set manually is only overridden by a later pipeline stage.
 * - Rejected and Withdrawn share the terminal rank: whichever is reached first
 *   is kept (equal ranks never replace each other).
 */
export function nextStatus(current, incoming) {
  if (!current) return incoming;
  return rankOf(incoming) > rankOf(current) ? incoming : current;
}

const SOURCE_BY_DOMAIN = [
  [/linkedin\.com/i, 'LinkedIn'],
  [/indeed\.com/i, 'Indeed'],
  [/jobstreet\./i, 'JobStreet'],
  [/mycareersfuture\./i, 'MyCareersFuture'],
];

/** Best-effort job source from the sender address; "Other" when unknown. */
export function guessSource(from = '') {
  return SOURCE_BY_DOMAIN.find(([rx]) => rx.test(from))?.[1] ?? 'Other';
}

/**
 * Finds the application an email belongs to (case-insensitive):
 * 1. same company + role;
 * 2. role known but unmatched: an open application at that company whose role is still unknown;
 * 3. role missing: the company's most recently updated application that is not closed.
 */
export async function findMatchingApplication(userId, company, role) {
  const byRecency = { updatedAt: -1, _id: -1 };
  const open = { $nin: CLOSED_STATUSES };

  if (role) {
    const exact = await Application.findOne({ userId, company, role }).collation(CASE_INSENSITIVE).sort(byRecency);
    if (exact) return exact;
    return Application.findOne({ userId, company, role: '', status: open }).collation(CASE_INSENSITIVE).sort(byRecency);
  }
  return Application.findOne({ userId, company, status: open }).collation(CASE_INSENSITIVE).sort(byRecency);
}

/**
 * Applies one classified job email for a user. Returns "created", "updated",
 * or "duplicate" (an event for this Gmail message already exists).
 */
export async function applyJobEmail(userId, email, classification) {
  const { company, role, status, summary } = classification;

  // Idempotency: never write two events for the same Gmail message.
  if (await StatusEvent.exists({ userId, gmailMessageId: email.id })) return 'duplicate';

  const event = {
    userId,
    status,
    date: email.date,
    source: 'gmail',
    gmailMessageId: email.id,
    subject: (email.subject ?? '').slice(0, 500),
    summary: (summary ?? '').slice(0, 1000),
  };

  const match = await findMatchingApplication(userId, company, role);

  if (!match) {
    const application = await Application.create({
      userId,
      company,
      role: role ?? '',
      status,
      appliedAt: email.date,
      source: guessSource(email.from),
      origin: 'gmail',
      // An email already read in Gmail has been seen, so it needs no review here.
      needsReview: email.unread !== false,
    });
    await StatusEvent.create({ ...event, applicationId: application._id });
    return 'created';
  }

  if (!match.role && role) match.role = role;
  match.status = nextStatus(match.status, status);
  // Needs review = the application has an unread email; a new unread one flags it again.
  if (email.unread !== false) match.needsReview = true;
  // Touch updatedAt so "most recently updated" reflects email activity too.
  match.updatedAt = new Date();
  await match.save();

  // The event records what this email said, even when it did not advance the status.
  await StatusEvent.create({ ...event, applicationId: match._id });
  return 'updated';
}
