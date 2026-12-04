import { useHealth } from '../api/health';

/** Small indicator showing whether the API and MongoDB are reachable. */
export default function HealthBadge() {
  const { data, isLoading, isError } = useHealth();

  let tone = 'bg-slate-100 text-slate-600';
  let dot = 'bg-slate-400';
  let label = 'Checking API…';

  if (isError) {
    tone = 'bg-red-50 text-red-700';
    dot = 'bg-red-500';
    label = 'API offline';
  } else if (!isLoading && data) {
    const ok = data.status === 'ok';
    tone = ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700';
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
