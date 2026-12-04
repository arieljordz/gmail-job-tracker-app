import { useEffect } from 'react';

const APP = 'Job Tracker';

/** Sets the tab title (and what screen readers announce on navigation). */
export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : APP;
  }, [title]);
}
