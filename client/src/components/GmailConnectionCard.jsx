import { startGoogleSignIn, useDisconnectGmail, useMe } from '../api/auth';

/** Gmail connection status with connect / disconnect controls. */
export default function GmailConnectionCard() {
  const { data: user } = useMe();
  const disconnect = useDisconnectGmail();
  if (!user) return null;

  const connected = user.gmailConnected;

  function onDisconnect() {
    if (window.confirm('Disconnect Gmail? Google access will be revoked and automatic imports will stop.')) {
      disconnect.mutate();
    }
  }

  return (
    <section aria-labelledby="gmail-heading" className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="gmail-heading" className="text-lg font-semibold">
            Gmail connection
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {connected ? (
              <>
                Connected as <strong>{user.email}</strong> with read-only access.
              </>
            ) : (
              'Not connected. Connect Gmail to import application updates automatically.'
            )}
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${
            connected ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
          }`}
        >
          {connected ? 'Connected' : 'Disconnected'}
        </span>
      </div>

      <div className="mt-4">
        {connected ? (
          <button
            type="button"
            onClick={onDisconnect}
            disabled={disconnect.isPending}
            className="rounded-md border border-red-200 dark:border-red-500/30 px-4 py-2 text-sm font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:opacity-50"
          >
            {disconnect.isPending ? 'Disconnecting…' : 'Disconnect Gmail'}
          </button>
        ) : (
          <button
            type="button"
            onClick={startGoogleSignIn}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
          >
            Connect Gmail
          </button>
        )}
      </div>
    </section>
  );
}
