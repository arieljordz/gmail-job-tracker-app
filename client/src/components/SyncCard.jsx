import { useMe } from '../api/auth';
import { useSyncNow, useSyncStatus } from '../api/sync';

const timeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const STATS = [
  ['scanned', 'Scanned'],
  ['newEmails', 'New'],
  ['created', 'Added'],
  ['updated', 'Updated'],
  ['skipped', 'Skipped'],
  ['errors', 'Failed'],
];

/** Gmail sync controls: Sync now, last synced time and the latest result. */
export default function SyncCard() {
  const { data: user } = useMe();
  const connected = Boolean(user?.gmailConnected);
  const { data: status } = useSyncStatus({ enabled: Boolean(user) });
  const syncNow = useSyncNow();

  const running = syncNow.isPending || status?.syncInProgress;
  const result = status?.lastSyncResult;

  return (
    <section aria-labelledby="sync-heading" className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="sync-heading" className="text-lg font-semibold">
            Gmail sync
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Finds application emails (confirmations, assessments, interviews, offers, rejections) and updates your
            tracker. Runs automatically every 6 hours while Gmail is connected.
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Last synced: {status?.lastSyncedAt ? timeFmt.format(new Date(status.lastSyncedAt)) : 'never'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => syncNow.mutate()}
          disabled={!connected || running}
          className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {running && (
            <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          )}
          {running ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      {!connected && <p className="mt-4 text-sm text-amber-700 dark:text-amber-300">Connect Gmail above to enable syncing.</p>}

      {running && (
        <p role="status" className="mt-4 text-sm text-slate-600 dark:text-slate-400">
          Reading your recent application emails. The first sync can take a few minutes.
        </p>
      )}

      {result && !running && (
        <div className="mt-4">
          {result.error ? (
            <p role="alert" className="rounded-md bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
              Last sync failed: {result.error}
            </p>
          ) : (
            <dl className="grid grid-cols-3 gap-3 sm:grid-cols-6">
              {STATS.map(([key, label]) => (
                <div key={key} className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
                  <dd className={`text-lg font-semibold ${key === 'errors' && result[key] ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-slate-100'}`}>
                    {result[key] ?? 0}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {!result.error && result.aiRechecked > 0 && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {result.aiRechecked} {result.aiRechecked === 1 ? 'email' : 'emails'} re-checked by AI (local Ollama)
            </p>
          )}
          {result.trigger && (
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {result.trigger === 'scheduled' ? 'Scheduled' : 'Manual'} sync
              {result.finishedAt ? `, finished ${timeFmt.format(new Date(result.finishedAt))}` : ''}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
