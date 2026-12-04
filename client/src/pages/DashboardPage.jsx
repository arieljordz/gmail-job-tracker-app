import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { getErrorMessage } from '../api/client';
import { useStats } from '../api/stats';
import { FollowUpBadge, NeedsReviewBadge, StatusBadge } from '../components/Badges';
import Spinner from '../components/Spinner';
import { useAppDrawer } from '../hooks/useAppDrawer';
import { STATUSES } from '../lib/constants';
import { daysSince, formatDate } from '../lib/format';
import { useTheme } from '../lib/theme';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

// Single-series charts share one hue (sequential blue: step 500 on light, step 400 on dark),
// with hairline recessive grids; text stays in text colors.
const CHART_COLORS = {
  light: { series: '#2370cd', grid: '#e2e8f0', axis: '#64748b', cursor: '#f1f5f9' },
  dark: { series: '#338ced', grid: '#334155', axis: '#94a3b8', cursor: '#1e293b' },
};
const useChartColors = () => CHART_COLORS[useTheme().dark ? 'dark' : 'light'];

const weekFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const weekLabel = (iso) => weekFmt.format(new Date(`${iso}T00:00:00Z`));
const percent = (r) => (r === null ? '—' : `${Math.round(r * 100)}%`);
const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

function Card({ title, description, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 ${className}`}>
      <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function StatTile({ label, value, detail }) {
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5">
      <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{label}</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">{value}</p>
      {detail && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{detail}</p>}
    </div>
  );
}

/** Horizontal bars for a short list of categories; value label at the bar tip. */
function BarList({ rows, label }) {
  const { series } = useChartColors();
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul aria-label={label} className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[7.5rem_1fr] items-center gap-3 text-sm">
          <span className="truncate">{r.label}</span>
          <span className="flex items-center gap-2" title={`${r.name}: ${r.count}`}>
            <span
              aria-hidden="true"
              className="h-4 rounded-r"
              style={{ width: `${(r.count / max) * 85}%`, minWidth: r.count ? 4 : 0, background: series }}
            />
            <span className="tabular-nums text-slate-700 dark:text-slate-300">
              {r.count}
              <span className="sr-only"> {r.name}</span>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function WeekTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const { weekStart, count } = payload[0].payload;
  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm shadow-md">
      <p className="font-medium text-slate-900 dark:text-slate-100">Week of {weekLabel(weekStart)}</p>
      <p className="text-slate-600 dark:text-slate-400">{plural(count, 'application')}</p>
    </div>
  );
}

function PerWeekChart({ data }) {
  const colors = useChartColors();
  const empty = data.every((w) => w.count === 0);
  return (
    <>
      <div aria-hidden="true" className="h-60">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
            <CartesianGrid vertical={false} stroke={colors.grid} />
            <XAxis
              dataKey="weekStart"
              tickFormatter={weekLabel}
              tick={{ fill: colors.axis, fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: colors.grid }}
              interval="preserveStartEnd"
              minTickGap={12}
            />
            <YAxis
              allowDecimals={false}
              tick={{ fill: colors.axis, fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              domain={[0, (max) => Math.max(4, max)]}
            />
            <Tooltip content={<WeekTooltip />} cursor={{ fill: colors.cursor }} />
            <Bar dataKey="count" fill={colors.series} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {empty && <p className="mt-2 text-center text-sm text-slate-500 dark:text-slate-400">No applications in the last 12 weeks.</p>}
      <table className="sr-only">
        <caption>Applications per week</caption>
        <thead>
          <tr>
            <th scope="col">Week of</th>
            <th scope="col">Applications</th>
          </tr>
        </thead>
        <tbody>
          {data.map((w) => (
            <tr key={w.weekStart}>
              <td>{weekLabel(w.weekStart)}</td>
              <td>{w.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function FollowUps({ followUps, onOpen }) {
  if (!followUps.count) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Nothing to chase: no application has been waiting at Applied for more than {followUps.days} days.
      </p>
    );
  }
  return (
    <>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {followUps.items.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              onClick={() => onOpen(a.id)}
              className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <span className="font-medium text-slate-900 dark:text-slate-100">{a.company}</span>
              <span className="text-sm text-slate-600 dark:text-slate-400">{a.role || 'Role unknown'}</span>
              <span className="ml-auto text-xs text-slate-500 dark:text-slate-400">
                Applied {formatDate(a.appliedAt)} · no update for {daysSince(a.updatedAt)} days
              </span>
            </button>
          </li>
        ))}
      </ul>
      {followUps.count > followUps.items.length && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Showing the {followUps.items.length} longest-waiting of {followUps.count}.
        </p>
      )}
    </>
  );
}

export default function DashboardPage() {
  useDocumentTitle('Dashboard');
  const { data, isLoading, isError, error, refetch } = useStats();
  const { open } = useAppDrawer();

  if (isLoading) {
    return (
      <div className="mt-10 flex justify-center">
        <Spinner label="Loading dashboard…" />
      </div>
    );
  }
  if (isError) {
    return (
      <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-6 text-sm text-rose-800 dark:text-rose-300">
        Couldn't load the dashboard: {getErrorMessage(error)}
        <button type="button" onClick={() => refetch()} className="ml-2 font-medium underline">
          Retry
        </button>
      </div>
    );
  }

  const inProgress = ['Screening', 'Assessment', 'Interview', 'Offer'].reduce((n, s) => n + data.byStatus[s], 0);

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>

      {data.total === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 p-10 text-center">
          <p className="font-medium text-slate-700 dark:text-slate-300">No applications yet</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Add one on the <Link to="/board" className="text-indigo-600 dark:text-indigo-400 hover:underline">Board</Link>, or run{' '}
            <Link to="/settings" className="text-indigo-600 dark:text-indigo-400 hover:underline">Sync now</Link> to import them from Gmail.
          </p>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Applications" value={data.total.toLocaleString()} />
            <StatTile
              label="Response rate"
              value={percent(data.responseRate)}
              detail={`${data.responded} of ${data.total} moved past Applied`}
            />
            <StatTile label="In progress" value={inProgress} detail="Screening, assessment, interview or offer" />
            <StatTile
              label="Follow-ups due"
              value={data.followUps.count}
              detail={`Still Applied after ${data.followUps.days}+ days`}
            />
          </div>

          {data.needsReview > 0 && (
            <p className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 dark:bg-amber-500/10 px-4 py-2.5 text-sm text-amber-900 dark:text-amber-300">
              <NeedsReviewBadge />
              {plural(data.needsReview, 'Gmail import')} to check. Open them from the{' '}
              <Link to="/board" className="font-medium underline">
                Board
              </Link>{' '}
              (tick “Needs review only”).
            </p>
          )}

          <div className="grid gap-6 lg:grid-cols-3">
            <Card title="Applications per week" description="By applied date, last 12 weeks" className="lg:col-span-2">
              <PerWeekChart data={data.perWeek} />
            </Card>
            <Card title="By status">
              <BarList
                label="Applications by status"
                rows={STATUSES.map((s) => ({
                  key: s,
                  name: s,
                  label: <StatusBadge status={s} />,
                  count: data.byStatus[s],
                }))}
              />
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <Card
              title="Follow-ups"
              description={
                <>
                  <FollowUpBadge days={data.followUps.days} /> Applications still at Applied with no update for over{' '}
                  {data.followUps.days} days. Change the number of days in{' '}
                  <Link to="/settings" className="text-indigo-600 dark:text-indigo-400 hover:underline">
                    Settings
                  </Link>
                  .
                </>
              }
              className="lg:col-span-2"
            >
              <FollowUps followUps={data.followUps} onOpen={open} />
            </Card>
            <Card title="By source">
              <BarList
                label="Applications by source"
                rows={data.bySource.map((r) => ({ key: r.source, name: r.source, label: r.source, count: r.count }))}
              />
            </Card>
          </div>
        </>
      )}
    </section>
  );
}
