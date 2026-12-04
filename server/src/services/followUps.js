/**
 * Follow-up reminders: an application still at "Applied" whose last update
 * (any change to it, including a Gmail import) is older than the user's
 * `settings.followUpDays` (default 14). The client mirrors this rule.
 */
export const DEFAULT_FOLLOW_UP_DAYS = 14;

export function followUpCutoff(days = DEFAULT_FOLLOW_UP_DAYS, now = new Date()) {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export function followUpFilter(userId, days, now) {
  return { userId, status: 'Applied', updatedAt: { $lt: followUpCutoff(days, now) } };
}
