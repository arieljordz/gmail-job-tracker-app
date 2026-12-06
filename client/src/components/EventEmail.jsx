import { useState } from 'react';
import { useEventEmail } from '../api/emails';
import { getErrorMessage } from '../api/client';
import { formatEventDate } from '../lib/format';
import Spinner from './Spinner';

const URL_PATTERN = /(https?:\/\/[^\s<>"']+)/g;
// Trailing punctuation usually ends the sentence, not the link.
const TRAILING = /[.,;:!?)\]]+$/;

/** Plain text with http(s) links made clickable; everything else stays text (React escapes it). */
function Linkified({ text }) {
  return text.split(URL_PATTERN).map((part, i) => {
    if (i % 2 === 0) return part;
    const trail = part.match(TRAILING)?.[0] ?? '';
    const url = trail ? part.slice(0, -trail.length) : part;
    return (
      <span key={i}>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="break-all text-indigo-600 dark:text-indigo-400 underline hover:text-indigo-800 dark:hover:text-indigo-300"
        >
          {url}
        </a>
        {trail}
      </span>
    );
  });
}

function GmailLink({ href }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
    >
      Open in Gmail ↗
    </a>
  );
}

/** "Show email" toggle for a Gmail timeline entry; the email is fetched live on first open. */
export default function EventEmail({ applicationId, eventId }) {
  const [open, setOpen] = useState(false);
  const { data: email, isFetching, isError, error, refetch } = useEventEmail(applicationId, eventId, { enabled: open });
  const code = error?.response?.data?.error?.code;
  const canRetry = isError && !['GMAIL_NOT_CONNECTED', 'GMAIL_REAUTH_REQUIRED', 'EMAIL_NOT_FOUND', 'GMAIL_CLIENT_MISMATCH', 'NO_EMAIL'].includes(code);

  return (
    <div className="mt-1.5">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="rounded text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        {open ? 'Hide email' : 'Show email'}
      </button>

      {open && (
        <div className="mt-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm">
          {isFetching && !email ? (
            <Spinner label="Loading email from Gmail…" />
          ) : isError ? (
            <p className="text-rose-700 dark:text-rose-300">
              {getErrorMessage(error)}{' '}
              {canRetry && (
                <button type="button" onClick={() => refetch()} className="font-medium underline">
                  Retry
                </button>
              )}
            </p>
          ) : email ? (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                <dt className="font-medium">From</dt>
                <dd className="break-words">{email.from || '—'}</dd>
                <dt className="font-medium">To</dt>
                <dd className="break-words">{email.to || '—'}</dd>
                <dt className="font-medium">Date</dt>
                <dd>{formatEventDate(email.date)}</dd>
              </dl>
              <div className="mt-2 max-h-96 overflow-y-auto whitespace-pre-wrap break-words border-t border-slate-100 dark:border-slate-800 pt-2 text-slate-800 dark:text-slate-200">
                {email.body ? <Linkified text={email.body} /> : <span className="text-slate-500 dark:text-slate-400">(No text content)</span>}
              </div>
              {email.truncated && (
                <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">Email truncated — open in Gmail for the rest.</p>
              )}
              <p className="mt-2 text-xs">
                <GmailLink href={email.gmailUrl} />
              </p>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
