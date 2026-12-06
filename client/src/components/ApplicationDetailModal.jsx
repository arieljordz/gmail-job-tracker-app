import { useState } from 'react';
import toast from 'react-hot-toast';
import { useApplication, useChangeStatus, useDeleteApplication, useUpdateApplication } from '../api/applications';
import { getErrorMessage } from '../api/client';
import { useAppDrawer } from '../hooks/useAppDrawer';
import { STATUSES } from '../lib/constants';
import { daysAgoLabel, formatDate } from '../lib/format';
import ApplicationFormModal from './ApplicationFormModal';
import { NeedsReviewBadge, SourceBadge, StatusBadge } from './Badges';
import Modal from './Modal';
import Spinner from './Spinner';
import StatusTimeline from './StatusTimeline';

function DetailBody({ app, onClose }) {
  const [editing, setEditing] = useState(false);
  const changeStatus = useChangeStatus();
  const review = useUpdateApplication();
  const remove = useDeleteApplication();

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
      <div className="px-6 py-5">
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
            <label htmlFor="detail-quick-status" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Status
            </label>
            <select
              id="detail-quick-status"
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
          <div className="ml-auto flex gap-1">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={remove.isPending}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-60"
            >
              Delete
            </button>
          </div>
        </div>
      </div>

      <section className="border-t border-slate-200 dark:border-slate-700 px-6 py-5">
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">History</h3>
        <StatusTimeline applicationId={app.id} />
      </section>

      {editing && <ApplicationFormModal application={app} onClose={() => setEditing(false)} />}
    </>
  );
}

function DetailModal({ id, onClose }) {
  const { data: app, isLoading, isError, error, refetch } = useApplication(id);
  const missing = isError && error?.response?.status === 404;

  const title = app?.company ?? (isLoading ? 'Application' : missing ? 'Application not found' : "Couldn't load this application");

  return (
    <Modal title={title} onClose={onClose}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="px-6 py-5">
            <Spinner label="Loading application…" />
          </div>
        ) : isError ? (
          <div className="px-6 py-5 text-sm text-slate-600 dark:text-slate-400">
            <p>{missing ? 'It may have been deleted.' : getErrorMessage(error)}</p>
            {!missing && (
              <button type="button" onClick={() => refetch()} className="mt-3 font-medium text-indigo-600 dark:text-indigo-400 hover:underline">
                Retry
              </button>
            )}
          </div>
        ) : (
          <DetailBody app={app} onClose={onClose} />
        )}
      </div>
    </Modal>
  );
}

/** Detail modal for the application in `?app=<id>`; mounted once in Layout. */
export default function ApplicationDetailModal() {
  const { openId, close } = useAppDrawer();
  if (!openId) return null;
  return <DetailModal key={openId} id={openId} onClose={close} />;
}
