import { useHealth } from '../api/health';

/** Small indicator showing whether the API and MongoDB are reachable. */
export default function HealthBadge() {
  const { data, isLoading, isError } = useHealth();

  let tone = 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400';
  let dot = 'bg-slate-400';
  let label = 'Checking API…';

  if (isError) {
    tone = 'bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300';
    dot = 'bg-red-500';
    label = 'API offline';
  } else if (!isLoading && data) {
    const ok = data.status === 'ok';
    tone = ok ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300';
    dot = ok ? 'bg-emerald-500' : 'bg-amber-500';
    label = ok ? 'API & DB online' : `DB ${data.db}`;
  }

  return (
    <span role="status" className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium ${tone}`}>
      <span aria-hidden="true" className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
