import { STATUS_STYLES } from '../lib/constants';

export function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${
        STATUS_STYLES[status] ?? STATUS_STYLES.Withdrawn
      }`}
    >
      {status}
    </span>
  );
}

export function SourceBadge({ source }) {
  return (
    <span className="inline-flex items-center rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-400">
      {source}
    </span>
  );
}

export function NeedsReviewBadge() {
  return (
    <span className="inline-flex items-center rounded-md bg-amber-100 dark:bg-amber-500/20 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
      Needs review
    </span>
  );
}

export function FollowUpBadge({ days }) {
  return (
    <span
      title={`Still Applied with no update for over ${days} days`}
      className="inline-flex items-center gap-1 rounded-md bg-orange-100 dark:bg-orange-500/20 px-2 py-0.5 text-xs font-medium text-orange-800 dark:text-orange-300"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3 w-3" fill="currentColor">
        <path d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm.75-12.25a.75.75 0 0 0-1.5 0V10c0 .2.08.39.22.53l2.5 2.5a.75.75 0 1 0 1.06-1.06l-2.28-2.28V5.75Z" />
      </svg>
      Follow up
    </span>
  );
}
