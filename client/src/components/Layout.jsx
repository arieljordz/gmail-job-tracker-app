import { NavLink, Outlet, useMatch } from 'react-router-dom';
import ApplicationDrawer from './ApplicationDrawer';
import HealthBadge from './HealthBadge';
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
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <span className="text-lg font-semibold tracking-tight">Job Tracker</span>
          <nav aria-label="Main" className="flex flex-1 flex-wrap gap-1">
            {NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <HealthBadge />
          <UserMenu />
        </div>
      </header>
      <main className={`mx-auto px-4 py-8 ${wide ? 'max-w-[110rem]' : 'max-w-6xl'}`}>
        <Outlet />
      </main>
      <ApplicationDrawer />
    </div>
  );
}
