import { useApplicationEvents } from '../api/applications';
import { formatEventDate } from '../lib/format';
import { StatusBadge } from './Badges';
import EventEmail from './EventEmail';
import Spinner from './Spinner';

/** Status history, newest first; Gmail-triggered entries show the email's subject and summary. */
export default function StatusTimeline({ applicationId }) {
  const { data: events, isLoading, isError, refetch } = useApplicationEvents(applicationId);

  if (isLoading) {
    return (
      <div className="py-4">
        <Spinner label="Loading history…" />
      </div>
    );
  }
  if (isError) {
    return (
      <p className="py-4 text-sm text-rose-700 dark:text-rose-300">
        Couldn't load the history.{' '}
        <button type="button" onClick={() => refetch()} className="font-medium underline">
          Retry
        </button>
      </p>
    );
  }
  if (!events.length) return <p className="py-4 text-sm text-slate-500 dark:text-slate-400">No status changes yet.</p>;

  return (
    <ol className="relative ml-2 border-l border-slate-200 dark:border-slate-700">
      {events.map((e) => (
        <li key={e.id} className="mb-5 ml-5 last:mb-0">
          <span
            aria-hidden="true"
            className={`absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-slate-900 ${
              e.source === 'gmail' ? 'bg-rose-400' : 'bg-indigo-400'
            }`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={e.status} />
            <span className="text-xs text-slate-500 dark:text-slate-400">
              <time dateTime={new Date(e.date).toISOString()}>{formatEventDate(e.date)}</time>
              {' · '}
              {e.source === 'gmail' ? 'From Gmail' : 'Manual'}
            </span>
          </div>
          {e.source === 'gmail' && (e.subject || e.summary) && (
            <div className="mt-1.5 rounded-md bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-sm">
              {e.subject && <p className="font-medium text-slate-800 dark:text-slate-200">“{e.subject}”</p>}
              {e.summary && <p className="mt-0.5 text-slate-600 dark:text-slate-400">{e.summary}</p>}
            </div>
          )}
          {e.source === 'gmail' && e.gmailMessageId && <EventEmail applicationId={applicationId} eventId={e.id} />}
        </li>
      ))}
    </ol>
  );
}
