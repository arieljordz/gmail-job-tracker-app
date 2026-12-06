import { NavLink, Outlet, useMatch } from 'react-router-dom';
import ApplicationDetailModal from './ApplicationDetailModal';
import HealthBadge from './HealthBadge';
import ThemeToggle from './ThemeToggle';
import UserMenu from './UserMenu';
import { useOAuthNotice } from '../hooks/useOAuthNotice';

const NAV = [
  { to: '/board', label: 'Board' },
  { to: '/applications', label: 'Applications' },
  { to: '/dashboard', label: 'Dashboard' },
  { to: '/settings', label: 'Settings' },
];

export default function Layout() {
  useOAuthNotice();
  // The board needs the width for seven columns.
  const wide = Boolean(useMatch('/board'));

  return (
    <div className="min-h-screen">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-indigo-600 focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to content
      </a>
      <header className="border-b border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <span className="text-lg font-semibold tracking-tight">Job Tracker</span>
          <nav aria-label="Main" className="flex flex-1 flex-wrap gap-1">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    isActive ? 'bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <HealthBadge />
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>
      <main id="main" tabIndex={-1} className={`mx-auto px-4 py-8 focus:outline-none ${wide ? 'max-w-[110rem]' : 'max-w-6xl'}`}>
        <Outlet />
      </main>
      <ApplicationDetailModal />
    </div>
  );
}
