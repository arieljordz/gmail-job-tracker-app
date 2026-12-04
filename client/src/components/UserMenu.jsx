import { useNavigate } from 'react-router-dom';
import { useLogout, useMe } from '../api/auth';

export default function UserMenu() {
  const { data: user } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  if (!user) return null;

  const initials = (user.name || user.email).slice(0, 1).toUpperCase();

  return (
    <div className="flex items-center gap-3">
      {user.avatar ? (
        <img src={user.avatar} alt="" referrerPolicy="no-referrer" className="h-8 w-8 rounded-full" />
      ) : (
        <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-sm font-semibold text-indigo-700 dark:text-indigo-300">
          {initials}
        </span>
      )}
      <span className="hidden text-sm text-slate-700 dark:text-slate-300 sm:inline">{user.name || user.email}</span>
      <button
        type="button"
        disabled={logout.isPending}
        onClick={() => logout.mutate(undefined, { onSuccess: () => navigate('/login', { replace: true }) })}
        className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50"
      >
        Sign out
      </button>
    </div>
  );
}
