import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { useApplications, useDeleteApplication, useUpdateApplication } from '../api/applications';
import { api, getErrorMessage } from '../api/client';
import { FollowUpBadge, NeedsReviewBadge, SourceBadge, StatusBadge } from '../components/Badges';
import { isFollowUpDue, useFollowUpDays } from '../lib/followUps';
import ApplicationFormModal from '../components/ApplicationFormModal';
import ConfirmModal from '../components/ConfirmModal';
import { useAppDrawer } from '../hooks/useAppDrawer';
import Spinner from '../components/Spinner';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { SOURCES, STATUSES } from '../lib/constants';
import { daysSince, formatDate } from '../lib/format';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const COLUMNS = [
  { key: 'company', label: 'Company', sortable: true },
  { key: 'role', label: 'Role', sortable: true },
  { key: 'status', label: 'Status', sortable: true },
  { key: 'emailCount', label: 'Emails', sortable: true },
  { key: 'source', label: 'Source', sortable: true },
  { key: 'appliedAt', label: 'Applied', sortable: true },
  { key: 'location', label: 'Location', sortable: false },
];

const PAGE_SIZES = ['5', '10', '15', '20', 'all'];
const DEFAULT_PAGE_SIZE = '10';
/** What the default view's header shows as sorted. */
const DEFAULT_SORT = '-appliedAt';
const FILTER_KEYS = ['q', 'status', 'source', 'from', 'to', 'needsReview'];

const inputClass =
  'rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30';

/** Filters, sort, page and page size live in the URL so views are linkable and survive reloads. */
function useListParams() {
  const [params, setParams] = useSearchParams();
  const state = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? '',
    source: params.get('source') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    // 'true' = unread (Needs review) only; '' = everything.
    needsReview: params.get('needsReview') === 'true' ? 'true' : '',
    // Empty = the server's default view: Needs review first, then newest applied.
    sort: params.get('sort') ?? '',
    page: Number(params.get('page')) || 1,
    limit: PAGE_SIZES.includes(params.get('limit')) ? params.get('limit') : DEFAULT_PAGE_SIZE,
  };

  const update = (changes, { resetPage = true } = {}) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === '' || value == null) next.delete(key);
      else next.set(key, String(value));
    }
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  };

  return [state, update];
}

function SortHeader({ column, sort, onSort }) {
  const field = sort.replace(/^-/, '');
  const active = field === column.key;
  const desc = sort.startsWith('-');

  if (!column.sortable) {
    return (
      <th scope="col" className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {column.label}
      </th>
    );
  }

  return (
    <th
      scope="col"
      aria-sort={active ? (desc ? 'descending' : 'ascending') : 'none'}
      className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
    >
      <button
        type="button"
        onClick={() => onSort(active && !desc ? `-${column.key}` : column.key)}
        className="inline-flex items-center gap-1 rounded uppercase hover:text-slate-800 dark:hover:text-slate-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        {column.label}
        <span aria-hidden="true" className={active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-300'}>
          {active ? (desc ? '▼' : '▲') : '↕'}
        </span>
      </button>
    </th>
  );
}

export default function ApplicationsPage() {
  useDocumentTitle('Applications');
  const [state, update] = useListParams();
  const [search, setSearch] = useState(state.q);
  const debouncedSearch = useDebouncedValue(search);
  const [editing, setEditing] = useState(null); // null | 'new' | application
  const [deleting, setDeleting] = useState(null); // application awaiting delete confirmation
  const [deleteError, setDeleteError] = useState('');
  const { open: openDrawer } = useAppDrawer();
  const followUpDays = useFollowUpDays();

  useEffect(() => {
    if (debouncedSearch.trim() !== state.q) update({ q: debouncedSearch.trim() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch]);

  const { data, isLoading, isError, error, isFetching, refetch } = useApplications(state);
  const remove = useDeleteApplication();
  const review = useUpdateApplication();

  function markReviewed(app) {
    review.mutate(
      { id: app.id, needsReview: false },
      {
        onSuccess: () => toast.success(`${app.company} marked as reviewed`),
        onError: (err) => toast.error(getErrorMessage(err)),
      },
    );
  }

  const hasFilters = FILTER_KEYS.some((k) => state[k]);
  const items = data?.items ?? [];

  // After deleting the last row of the last page, step back to a page that exists.
  useEffect(() => {
    if (data && !isFetching && data.items.length === 0 && state.page > 1) {
      update({ page: data.totalPages > 1 ? data.totalPages : '' }, { resetPage: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, isFetching, state.page]);

  function onDelete(app) {
    setDeleteError('');
    setDeleting(app);
  }

  function confirmDelete() {
    setDeleteError('');
    remove.mutate(deleting.id, {
      onSuccess: () => {
        toast.success('Application deleted');
        setDeleting(null);
      },
      onError: (err) => setDeleteError(getErrorMessage(err)),
    });
  }

  // Same filters and sort as the table, without paging.
  const exportParams = new URLSearchParams(
    Object.entries({
      q: state.q,
      status: state.status,
      source: state.source,
      from: state.from,
      to: state.to,
      needsReview: state.needsReview,
      sort: state.sort,
    })
      .filter(([, v]) => v),
  );
  const exportHref = `${api.defaults.baseURL}/applications/export.csv${exportParams.size ? `?${exportParams}` : ''}`;

  function clearFilters() {
    setSearch('');
    update(Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])));
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Applications</h1>
        <a
          href={exportHref}
          download
          className="rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
        >
          Export CSV
        </a>
        <button
          type="button"
          onClick={() => setEditing('new')}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
        >
          + Add application
        </button>
      </div>

      {/* Filters */}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_auto_auto_auto_auto]">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Search
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Company, role, notes, tags…"
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Status
          <select value={state.status} onChange={(e) => update({ status: e.target.value })} className={inputClass}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Source
          <select value={state.source} onChange={(e) => update({ source: e.target.value })} className={inputClass}>
            <option value="">All sources</option>
            {SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Applied from
          <input type="date" value={state.from} max={state.to || undefined} onChange={(e) => update({ from: e.target.value })} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Applied to
          <input type="date" value={state.to} min={state.from || undefined} onChange={(e) => update({ to: e.target.value })} className={inputClass} />
        </label>
        <label className="flex items-center gap-2 self-end py-2 text-sm font-medium text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={state.needsReview === 'true'}
            onChange={(e) => update({ needsReview: e.target.checked ? 'true' : '' })}
            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 focus:ring-indigo-500"
          />
          Unread only
        </label>
        <div className="flex items-end">
          <button
            type="button"
            onClick={clearFilters}
            disabled={!hasFilters}
            className="rounded-md px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-40"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        {isLoading ? (
          <div className="flex justify-center p-12">
            <Spinner label="Loading applications" />
          </div>
        ) : isError ? (
          <div className="p-12 text-center text-sm">
            <p className="text-red-700 dark:text-red-300">Could not load applications: {getErrorMessage(error)}</p>
            <button type="button" onClick={() => refetch()} className="mt-3 text-indigo-600 dark:text-indigo-400 hover:underline">
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center">
            {hasFilters ? (
              <>
                <p className="text-slate-600 dark:text-slate-400">No applications match these filters.</p>
                <button type="button" onClick={clearFilters} className="mt-2 text-sm text-indigo-600 dark:text-indigo-400 hover:underline">
                  Clear filters
                </button>
              </>
            ) : (
              <>
                <p className="font-medium text-slate-800 dark:text-slate-200">No applications yet</p>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Add your first one, or connect Gmail to import them automatically.</p>
                <button
                  type="button"
                  onClick={() => setEditing('new')}
                  className="mt-4 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
                >
                  + Add application
                </button>
              </>
            )}
          </div>
        ) : (
          <div className={`overflow-x-auto transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
            <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-700 text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/60">
                <tr>
                  {COLUMNS.map((c) => (
                    <SortHeader key={c.key} column={c} sort={state.sort || DEFAULT_SORT} onSort={(sort) => update({ sort })} />
                  ))}
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((a) => {
                  const days = daysSince(a.appliedAt);
                  return (
                    <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openDrawer(a.id)}
                            className="font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-700 dark:hover:text-indigo-300 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          >
                            {a.company}
                          </button>
                          {isFollowUpDue(a, followUpDays) && <FollowUpBadge days={followUpDays} />}
                          {a.needsReview && (
                            <>
                              <NeedsReviewBadge />
                              <button
                                type="button"
                                onClick={() => markReviewed(a)}
                                disabled={review.isPending}
                                className="rounded px-1.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50"
                                aria-label={`Mark ${a.company} as reviewed`}
                              >
                                ✓ Mark reviewed
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">{a.role || <span className="text-slate-500 dark:text-slate-400">—</span>}</td>
                      <td className="px-4 py-3">
                        <StatusBadge status={a.status} />
                      </td>
                      <td
                        className={`px-4 py-3 tabular-nums ${a.emailCount ? 'text-slate-700 dark:text-slate-300' : 'text-slate-500 dark:text-slate-400'}`}
                      >
                        {a.emailCount ?? 0}
                      </td>
                      <td className="px-4 py-3">
                        <SourceBadge source={a.source} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-300">
                        {formatDate(a.appliedAt)}
                        {days !== null && <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">({days}d)</span>}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{a.location || <span className="text-slate-500 dark:text-slate-400">—</span>}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setEditing(a)}
                          className="rounded px-2 py-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          aria-label={`Edit ${a.company}`}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(a)}
                          disabled={remove.isPending}
                          className="rounded px-2 py-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 disabled:opacity-50"
                          aria-label={`Delete ${a.company}`}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > 0 && (
          <nav aria-label="Pagination" className="flex items-center justify-between border-t border-slate-200 dark:border-slate-700 px-4 py-3 text-sm text-slate-600 dark:text-slate-400">
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-2">
                <span>Rows per page</span>
                <select
                  value={state.limit}
                  onChange={(e) => update({ limit: e.target.value === DEFAULT_PAGE_SIZE ? '' : e.target.value })}
                  className="rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-2 py-1 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                >
                  {PAGE_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size === 'all' ? 'All' : size}
                    </option>
                  ))}
                </select>
              </label>
              <span>
                {(data.page - 1) * data.limit + 1}–{Math.min(data.page * data.limit, data.total)} of {data.total}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={data.page <= 1}
                onClick={() => update({ page: data.page - 1 }, { resetPage: false })}
                className="rounded-md border border-slate-300 dark:border-slate-600 px-3 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/60 disabled:opacity-40"
              >
                Previous
              </button>
              <span>
                Page {data.page} of {data.totalPages}
              </span>
              <button
                type="button"
                disabled={data.page >= data.totalPages}
                onClick={() => update({ page: data.page + 1 }, { resetPage: false })}
                className="rounded-md border border-slate-300 dark:border-slate-600 px-3 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/60 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </nav>
        )}
      </div>

      {editing && (
        <ApplicationFormModal application={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
      {deleting && (
        <ConfirmModal
          title="Delete application"
          pending={remove.isPending}
          error={deleteError}
          onConfirm={confirmDelete}
          onClose={() => setDeleting(null)}
        >
          Delete <strong>{deleting.company}</strong> – {deleting.role || 'application'}? Its status history is deleted too.{' '}
          <strong>This can't be undone.</strong>
        </ConfirmModal>
      )}
    </section>
  );
}
