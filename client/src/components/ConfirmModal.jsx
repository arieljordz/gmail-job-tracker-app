import Modal from './Modal';

/**
 * Confirmation dialog for a destructive action, on the shared Modal. Stays open
 * while `pending` and shows `error` inline; the parent closes it on success.
 */
export default function ConfirmModal({
  title,
  children,
  confirmLabel = 'Delete',
  pendingLabel = 'Deleting…',
  pending = false,
  error = '',
  onConfirm,
  onClose,
}) {
  return (
    <Modal title={title} onClose={pending ? () => {} : onClose} size="max-w-md">
      <div className="space-y-4 px-6 py-5">
        <div className="text-sm text-slate-700 dark:text-slate-300">{children}</div>
        {error && (
          <p role="alert" className="rounded-md bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            data-autofocus
            className="rounded-md px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className="rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-rose-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? pendingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
