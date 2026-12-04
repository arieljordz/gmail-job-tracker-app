import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMe } from '../api/auth';
import { getErrorMessage } from '../api/client';
import Spinner from './Spinner';

/** Route guard: renders child routes only for a signed-in user. */
export default function RequireAuth() {
  const { data: user, isLoading, isError, error, refetch } = useMe();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Loading your session" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-slate-700 dark:text-slate-300">Could not reach the server: {getErrorMessage(error)}</p>
        <button
          type="button"
          onClick={() => refetch()}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
        >
          Retry
        </button>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}
