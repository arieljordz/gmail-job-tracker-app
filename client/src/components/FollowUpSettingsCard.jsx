import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useUpdateSettings } from '../api/account';
import { getErrorMessage } from '../api/client';
import { useFollowUpDays } from '../lib/followUps';

/** Number of days an application can sit at "Applied" before it is flagged for follow-up. */
export default function FollowUpSettingsCard() {
  const current = useFollowUpDays();
  const [value, setValue] = useState(String(current));
  const [error, setError] = useState('');
  const update = useUpdateSettings();

  useEffect(() => setValue(String(current)), [current]);

  function onSubmit(e) {
    e.preventDefault();
    const days = Number(value);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      setError('Enter a whole number of days between 1 and 365');
      return;
    }
    setError('');
    update.mutate(
      { followUpDays: days },
      {
        onSuccess: () => toast.success(`Follow-up reminders after ${days} day${days === 1 ? '' : 's'}`),
        onError: (err) => setError(getErrorMessage(err)),
      },
    );
  }

  return (
    <section aria-labelledby="followups-heading" className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6">
      <h2 id="followups-heading" className="text-lg font-semibold">
        Follow-up reminders
      </h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
        Applications still at <strong>Applied</strong> with no update for longer than this are marked “Follow up” on the
        board, in the table and on the dashboard.
      </p>
      <form onSubmit={onSubmit} noValidate className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="follow-up-days" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Days without an update
          </label>
          <input
            id="follow-up-days"
            type="number"
            min="1"
            max="365"
            step="1"
            inputMode="numeric"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-invalid={Boolean(error) || undefined}
            aria-describedby={error ? 'follow-up-days-error' : undefined}
            className={`mt-1 block w-28 rounded-md border bg-white dark:bg-slate-900 px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 ${
              error ? 'border-rose-400 focus:ring-rose-500/30' : 'border-slate-300 dark:border-slate-600 focus:border-indigo-500 focus:ring-indigo-500/30'
            }`}
          />
        </div>
        <button
          type="submit"
          disabled={update.isPending || value === String(current)}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {update.isPending ? 'Saving…' : 'Save'}
        </button>
      </form>
      {error && (
        <p id="follow-up-days-error" className="mt-2 text-sm text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </section>
  );
}
