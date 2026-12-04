import { useState } from 'react';
import toast from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { useDeleteAccount } from '../api/account';
import { useMe } from '../api/auth';
import { getErrorMessage } from '../api/client';
import Modal from './Modal';

const CONFIRM_WORD = 'DELETE';

function ConfirmDeleteModal({ email, onClose }) {
  const [typed, setTyped] = useState('');
  const remove = useDeleteAccount();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  function onSubmit(e) {
    e.preventDefault();
    if (typed !== CONFIRM_WORD) return;
    setError('');
    remove.mutate(undefined, {
      onSuccess: () => {
        toast.success('Your account and data were deleted');
        navigate('/login', { replace: true });
      },
      onError: (err) => setError(getErrorMessage(err)),
    });
  }

  return (
    <Modal title="Delete account and data" onClose={onClose} size="max-w-lg">
      <form onSubmit={onSubmit} className="space-y-4 px-6 py-5">
        <p className="text-sm text-slate-700 dark:text-slate-300">This permanently deletes, for {email}:</p>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-300">
          <li>all your applications and their status history,</li>
          <li>the record of which Gmail messages were checked,</li>
          <li>your account and settings.</li>
        </ul>
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Google access to your Gmail is revoked. Your emails in Gmail are not touched. <strong>This can't be undone.</strong>
        </p>
        {error && (
          <p role="alert" className="rounded-md bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}
        <div>
          <label htmlFor="delete-confirm" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
            Type <span className="font-mono font-semibold">{CONFIRM_WORD}</span> to confirm
          </label>
          <input
            id="delete-confirm"
            data-autofocus
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            className="mt-1 block w-full rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-sm shadow-sm focus:border-rose-500 focus:outline-none focus:ring-2 focus:ring-rose-500/30"
          />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={typed !== CONFIRM_WORD || remove.isPending}
            className="rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {remove.isPending ? 'Deleting…' : 'Delete everything'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function DeleteAccountCard() {
  const { data: user } = useMe();
  const [open, setOpen] = useState(false);
  if (!user) return null;

  return (
    <section aria-labelledby="delete-heading" className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-white dark:bg-slate-900 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="delete-heading" className="text-lg font-semibold text-rose-700 dark:text-rose-300">
            Delete my account and data
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Revokes Gmail access and permanently deletes your applications, history and account.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md border border-rose-300 dark:border-rose-500/40 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
        >
          Delete account…
        </button>
      </div>
      {open && <ConfirmDeleteModal email={user.email} onClose={() => setOpen(false)} />}
    </section>
  );
}
