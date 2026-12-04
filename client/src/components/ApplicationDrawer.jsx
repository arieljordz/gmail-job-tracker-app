import { useEffect, useId, useRef } from 'react';
import toast from 'react-hot-toast';
import { useApplication, useChangeStatus, useDeleteApplication, useUpdateApplication } from '../api/applications';
import { getErrorMessage } from '../api/client';
import { useAppDrawer } from '../hooks/useAppDrawer';
import { STATUSES } from '../lib/constants';
import { daysAgoLabel, formatDate } from '../lib/format';
import ApplicationForm from './ApplicationForm';
import { NeedsReviewBadge, SourceBadge, StatusBadge } from './Badges';
import Spinner from './Spinner';
import StatusTimeline from './StatusTimeline';

function Section({ title, children }) {
  return (
    <section className="border-t border-slate-200 dark:border-slate-700 px-6 py-5">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title}</h3>
      {children}
    </section>
  );
}

function DrawerBody({ id, titleId, onClose }) {
  const { data: app, isLoading, isError, error, refetch } = useApplication(id);
  const changeStatus = useChangeStatus();
  const review = useUpdateApplication();
  const remove = useDeleteApplication();

  if (isLoading) {
    return (
      <div className="p-6">
        <h2 id={titleId} className="sr-only">
          Application details
        </h2>
        <Spinner label="Loading application…" />
      </div>
    );
  }
  if (isError) {
    const missing = error?.response?.status === 404;
    return (
      <div className="p-6">
        <h2 id={titleId} className="text-lg font-semibold">
          {missing ? 'Application not found' : "Couldn't load this application"}
        </h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          {missing ? 'It may have been deleted.' : getErrorMessage(error)}
        </p>
        {!missing && (
          <button type="button" onClick={() => refetch()} className="mt-3 text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
            Retry
          </button>
        )}
      </div>
    );
  }

  function onStatusChange(e) {
    const status = e.target.value;
    changeStatus.mutate(
      { id: app.id, status },
      {
        onSuccess: () => toast.success(`Moved to ${status}`),
        onError: (err) => toast.error(getErrorMessage(err)),
      },
    );
  }

  function markReviewed() {
    review.mutate(
      { id: app.id, needsReview: false },
      {
        onSuccess: () => toast.success('Marked as reviewed'),
        onError: (err) => toast.error(getErrorMessage(err)),
      },
    );
  }

  function onDelete() {
    if (!window.confirm(`Delete ${app.company} – ${app.role || 'application'}? This cannot be undone.`)) return;
    remove.mutate(app.id, {
      onSuccess: () => {
        toast.success('Application deleted');
        onClose();
      },
      onError: (err) => toast.error(getErrorMessage(err)),
    });
  }

  return (
    <>
      <div className="px-6 pt-6 pb-5">
        <h2 id={titleId} className="pr-10 text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          {app.company}
        </h2>
        <p className="text-slate-600 dark:text-slate-400">{app.role || <span className="text-slate-500 dark:text-slate-400">Role unknown</span>}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <StatusBadge status={app.status} />
          <SourceBadge source={app.source} />
          {app.needsReview && <NeedsReviewBadge />}
          <span>
            Applied {formatDate(app.appliedAt)} ({daysAgoLabel(app.appliedAt).toLowerCase()})
          </span>
          {app.origin === 'gmail' && <span>· Imported from Gmail</span>}
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="drawer-quick-status" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Status
            </label>
            <select
              id="drawer-quick-status"
              value={app.status}
              onChange={onStatusChange}
              disabled={changeStatus.isPending}
              className="mt-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            >
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </div>
          {app.needsReview && (
            <button
              type="button"
              onClick={markReviewed}
              disabled={review.isPending}
              className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:opacity-60"
            >
              ✓ Mark as reviewed
            </button>
          )}
          <button
            type="button"
            onClick={onDelete}
            disabled={remove.isPending}
            className="ml-auto rounded-md px-3 py-1.5 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-60"
          >
            Delete
          </button>
        </div>
      </div>

      <Section title="History">
        <StatusTimeline applicationId={app.id} />
      </Section>

      <Section title="Details">
        <ApplicationForm key={app.id} application={app} variant="panel" hideStatus />
      </Section>
    </>
  );
}

/** Slide-over detail panel for the application in `?app=<id>`; mounted once in Layout. */
export default function ApplicationDrawer() {
  const { openId, close } = useAppDrawer();
  const ref = useRef(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (openId && !dialog.open) dialog.showModal();
    if (!openId && dialog.open) dialog.close();
  }, [openId]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-xl overflow-y-auto bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 p-0 shadow-2xl backdrop:bg-slate-900/40 dark:backdrop:bg-black/60"
    >
      {openId && (
        <div className="relative min-h-full">
          <button
            type="button"
            onClick={close}
            aria-label="Close details"
            className="absolute top-5 right-5 z-10 rounded-md p-1 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="currentColor">
              <path d="M6.28 5.22a.75.75 0 0 0-1.06 1.06L8.94 10l-3.72 3.72a.75.75 0 1 0 1.06 1.06L10 11.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L11.06 10l3.72-3.72a.75.75 0 0 0-1.06-1.06L10 8.94 6.28 5.22Z" />
            </svg>
          </button>
          <DrawerBody key={openId} id={openId} titleId={titleId} onClose={close} />
        </div>
      )}
    </dialog>
  );
}
