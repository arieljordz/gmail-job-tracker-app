import { Navigate, useSearchParams } from 'react-router-dom';
import { startGoogleSignIn, useMe } from '../api/auth';
import Spinner from '../components/Spinner';
import { useDocumentTitle } from '../hooks/useDocumentTitle';

const ERRORS = {
  access_denied: 'Sign-in was cancelled on Google.',
  invalid_state: 'Your sign-in session expired or was tampered with. Please try again.',
  missing_code: 'Google did not return an authorization code. Please try again.',
  oauth_failed: 'Google sign-in failed. Please try again.',
  email_unverified: 'Your Google account email is not verified.',
  not_configured: 'Google sign-in is not configured on the server yet. See the README "Google Cloud setup".',
};

function GoogleLogo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const { data: user, isLoading } = useMe();
  const [params] = useSearchParams();
  const error = params.get('error');

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }
  if (user) return <Navigate to="/board" replace />;

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 shadow-sm">
        <h1 className="text-2xl font-semibold tracking-tight">Job Application Tracker</h1>
        <p className="mt-2 text-slate-600 dark:text-slate-400">
          Keep every application in one place and let your inbox update their status automatically.
        </p>

        {error && (
          <p role="alert" className="mt-6 rounded-md bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
            {ERRORS[error] ?? 'Sign-in failed. Please try again.'}
          </p>
        )}

        <button
          type="button"
          onClick={startGoogleSignIn}
          className="mt-6 flex w-full items-center justify-center gap-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-800/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900"
        >
          <GoogleLogo />
          Sign in with Google
        </button>

        <div className="mt-6 rounded-lg bg-slate-50 dark:bg-slate-800/60 p-4 text-sm text-slate-600 dark:text-slate-400">
          <p className="font-medium text-slate-800 dark:text-slate-200">What we access</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              <strong>Read-only</strong> Gmail access, used only to find job application emails. We can never
              send, change or delete your mail.
            </li>
            <li>We store the subject and a short summary of matching emails, never full message bodies.</li>
            <li>You can disconnect Gmail and revoke access at any time in Settings.</li>
          </ul>
        </div>
      </div>
    </main>
  );
}
