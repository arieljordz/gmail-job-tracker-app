import { useMe } from '../api/auth';

export const DEFAULT_FOLLOW_UP_DAYS = 14;

/** Mirrors server/src/services/followUps.js: still Applied and not updated for `days` days. */
export function isFollowUpDue(app, days = DEFAULT_FOLLOW_UP_DAYS, now = Date.now()) {
  if (app?.status !== 'Applied' || !app.updatedAt) return false;
  return now - new Date(app.updatedAt).getTime() > days * 24 * 60 * 60 * 1000;
}

export function useFollowUpDays() {
  const { data: user } = useMe();
  return user?.settings?.followUpDays ?? DEFAULT_FOLLOW_UP_DAYS;
}
