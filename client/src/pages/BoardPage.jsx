import { useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import toast from 'react-hot-toast';
import { useBoard, useChangeStatus } from '../api/applications';
import { getErrorMessage } from '../api/client';
import ApplicationFormModal from '../components/ApplicationFormModal';
import { FollowUpBadge, NeedsReviewBadge, SourceBadge } from '../components/Badges';
import Spinner from '../components/Spinner';
import { useAppDrawer } from '../hooks/useAppDrawer';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { STATUSES } from '../lib/constants';
import { daysAgoLabel } from '../lib/format';
import { isFollowUpDue, useFollowUpDays } from '../lib/followUps';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const COLUMN_ACCENT = {
  Applied: 'border-t-sky-400',
  Screening: 'border-t-violet-400',
  Assessment: 'border-t-amber-400',
  Interview: 'border-t-indigo-400',
  Offer: 'border-t-emerald-400',
  Rejected: 'border-t-rose-400',
  Withdrawn: 'border-t-slate-400',
};

function CardContent({ app }) {
  const followUpDays = useFollowUpDays();
  return (
    <>
      <p className="font-medium text-slate-900 dark:text-slate-100">{app.company}</p>
      <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{app.role || <span className="text-slate-500 dark:text-slate-400">Role unknown</span>}</p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <SourceBadge source={app.source} />
        {app.needsReview && <NeedsReviewBadge />}
        {isFollowUpDue(app, followUpDays) && <FollowUpBadge days={followUpDays} />}
        <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">{daysAgoLabel(app.appliedAt)}</span>
      </div>
    </>
  );
}

const cardClass =
  'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-left shadow-sm transition-shadow focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

function BoardCard({ app, onOpen, suppressClick }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: app.id, data: { app } });
  return (
    <li>
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`${app.company}, ${app.role || 'role unknown'}, ${app.status}. Press Enter to open, Space to move.`}
        onClick={() => {
          if (!suppressClick.current) onOpen(app.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onOpen(app.id);
            return;
          }
          listeners?.onKeyDown?.(e);
        }}
        className={`${cardClass} cursor-grab hover:shadow-md active:cursor-grabbing ${isDragging ? 'opacity-40' : ''}`}
      >
        <CardContent app={app} />
      </div>
    </li>
  );
}

function Column({ status, apps, onOpen, suppressClick }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      aria-label={`${status}, ${apps.length} application${apps.length === 1 ? '' : 's'}`}
      className={`flex w-72 shrink-0 flex-col rounded-xl border-t-4 bg-slate-100/80 dark:bg-slate-800/60 ${COLUMN_ACCENT[status]} ${
        isOver ? 'ring-2 ring-indigo-400' : ''
      }`}
    >
      <header className="flex items-center justify-between px-3 py-2.5">
        <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">{status}</h2>
        <span className="rounded-full bg-white dark:bg-slate-900 px-2 py-0.5 text-xs font-medium text-slate-600 dark:text-slate-400">{apps.length}</span>
      </header>
      <ul ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-3">
        {apps.map((a) => (
          <BoardCard key={a.id} app={a} onOpen={onOpen} suppressClick={suppressClick} />
        ))}
        {apps.length === 0 && (
          <li className="rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 px-3 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Drop here
          </li>
        )}
      </ul>
    </section>
  );
}

export default function BoardPage() {
  useDocumentTitle('Board');
  const { data, isLoading, isError, error, refetch } = useBoard();
  const changeStatus = useChangeStatus();
  const { open } = useAppDrawer();
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);
  const [activeApp, setActiveApp] = useState(null);
  const query = useDebouncedValue(search, 150).trim().toLowerCase();
  // The click that ends a pointer drag must not also open the detail modal.
  const suppressClick = useRef(false);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space'] } }),
  );

  const items = data?.items ?? [];
  const columns = useMemo(() => {
    const visible = items.filter(
      (a) =>
        (!reviewOnly || a.needsReview) &&
        (!query || a.company.toLowerCase().includes(query) || a.role.toLowerCase().includes(query)),
    );
    return Object.fromEntries(STATUSES.map((s) => [s, visible.filter((a) => a.status === s)]));
  }, [items, query, reviewOnly]);

  function onDragEnd({ active, over }) {
    setActiveApp(null);
    setTimeout(() => {
      suppressClick.current = false;
    }, 0);
    const app = active.data.current?.app;
    const status = over?.id;
    if (!app || !status || status === app.status) return;
    changeStatus.mutate(
      { id: app.id, status },
      { onError: (err) => toast.error(`Couldn't move ${app.company}: ${getErrorMessage(err)}`) },
    );
  }

  const announcements = {
    onDragStart: ({ active }) => `Picked up ${active.data.current?.app.company}.`,
    onDragOver: ({ active, over }) =>
      over ? `${active.data.current?.app.company} is over ${over.id}.` : `${active.data.current?.app.company} is not over a column.`,
    onDragEnd: ({ active, over }) =>
      over ? `${active.data.current?.app.company} moved to ${over.id}.` : `${active.data.current?.app.company} was dropped.`,
    onDragCancel: ({ active }) => `Moving ${active.data.current?.app.company} was cancelled.`,
  };

  return (
    <section>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Board</h1>
        <label className="sr-only" htmlFor="board-search">
          Search company or role
        </label>
        <input
          id="board-search"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search company or role"
          className="w-56 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
        />
        <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={reviewOnly}
            onChange={(e) => setReviewOnly(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-indigo-600 dark:text-indigo-400 focus:ring-indigo-500"
          />
          Needs review only
        </label>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
        >
          Add application
        </button>
      </div>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
        Drag a card to another column to change its status, or click it for details and history.
      </p>

      {data?.truncated && (
        <p role="status" className="mt-4 rounded-md bg-amber-50 dark:bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          Showing the {items.length.toLocaleString()} most recently updated applications. Use the Applications table to
          find older ones.
        </p>
      )}

      {isLoading ? (
        <div className="mt-10 flex justify-center">
          <Spinner label="Loading board…" />
        </div>
      ) : isError ? (
        <div className="mt-6 rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-6 text-sm text-rose-800 dark:text-rose-300">
          Couldn't load the board: {getErrorMessage(error)}
          <button type="button" onClick={() => refetch()} className="ml-2 font-medium underline">
            Retry
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-10 text-center">
          <p className="font-medium text-slate-700 dark:text-slate-300">No applications yet</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Add one manually, or run <strong>Sync now</strong> in Settings to import them from Gmail.
          </p>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          accessibility={{
            announcements,
            screenReaderInstructions: {
              draggable:
                'Press Space to pick up the application, use the arrow keys to move it to another column, then press Space to drop it, or Escape to cancel.',
            },
          }}
          onDragStart={({ active }) => {
            suppressClick.current = true;
            setActiveApp(active.data.current?.app ?? null);
          }}
          onDragEnd={onDragEnd}
          onDragCancel={() => {
            setActiveApp(null);
            suppressClick.current = false;
          }}
        >
          <div className="mt-5 flex gap-3 overflow-x-auto pb-4">
            {STATUSES.map((status) => (
              <Column key={status} status={status} apps={columns[status]} onOpen={open} suppressClick={suppressClick} />
            ))}
          </div>
          <DragOverlay>
            {activeApp ? (
              <div className={`${cardClass} w-68 rotate-2 cursor-grabbing shadow-lg`}>
                <CardContent app={activeApp} />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      {adding && <ApplicationFormModal onClose={() => setAdding(false)} />}
    </section>
  );
}
