import { setThemePreference, THEMES, useTheme } from '../lib/theme';

const LABELS = { system: 'System', light: 'Light', dark: 'Dark' };

const ICONS = {
  system: 'M3 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3l.5 2H14a.75.75 0 0 1 0 1.5H6A.75.75 0 0 1 6 16h1.5l.5-2H5a2 2 0 0 1-2-2V5Zm2-.5a.5.5 0 0 0-.5.5v7a.5.5 0 0 0 .5.5h10a.5.5 0 0 0 .5-.5V5a.5.5 0 0 0-.5-.5H5Z',
  light:
    'M10 2a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 2Zm0 13a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 15Zm0-8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm5.66-2.66a.75.75 0 0 1 0 1.06l-1.06 1.06a.75.75 0 1 1-1.06-1.06l1.06-1.06a.75.75 0 0 1 1.06 0Zm-9.2 9.2a.75.75 0 0 1 0 1.06l-1.06 1.06a.75.75 0 0 1-1.06-1.06l1.06-1.06a.75.75 0 0 1 1.06 0ZM18 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 18 10ZM5 10a.75.75 0 0 1-.75.75h-1.5a.75.75 0 0 1 0-1.5h1.5A.75.75 0 0 1 5 10Zm10.66 5.66a.75.75 0 0 1-1.06 0l-1.06-1.06a.75.75 0 0 1 1.06-1.06l1.06 1.06a.75.75 0 0 1 0 1.06Zm-9.2-9.2a.75.75 0 0 1-1.06 0L4.34 5.4A.75.75 0 0 1 5.4 4.34l1.06 1.06a.75.75 0 0 1 0 1.06Z',
  dark: 'M7.46 2.3a.75.75 0 0 1 .17.82 6 6 0 0 0 7.25 7.97.75.75 0 0 1 .97.98A7.5 7.5 0 1 1 6.64 2.13a.75.75 0 0 1 .82.17Z',
};

/** Three-way theme switch (System / Light / Dark) as a radio group. */
export default function ThemeToggle() {
  const { preference } = useTheme();
  return (
    <div role="radiogroup" aria-label="Color theme" className="inline-flex rounded-md bg-slate-100 p-0.5 dark:bg-slate-800">
      {THEMES.map((t) => {
        const selected = preference === t;
        return (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={selected}
            title={`${LABELS[t]} theme`}
            onClick={() => setThemePreference(t)}
            className={`rounded p-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              selected
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
              <path fillRule="evenodd" clipRule="evenodd" d={ICONS[t]} />
            </svg>
            <span className="sr-only">{LABELS[t]}</span>
          </button>
        );
      })}
    </div>
  );
}
