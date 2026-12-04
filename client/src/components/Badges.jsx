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
    <span className="inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
      {source}
    </span>
  );
}

export function NeedsReviewBadge() {
  return (
    <span className="inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
      Needs review
    </span>
  );
}
