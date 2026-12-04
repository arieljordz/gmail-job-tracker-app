import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';

const NOTICES = {
  denied: 'Signed in, but Gmail access was not granted. Connect Gmail from Settings to enable imports.',
  no_refresh_token: 'Signed in, but Google did not return offline access. Try "Connect Gmail" in Settings.',
};

/** Shows a one-time toast for the ?gmail= flag the OAuth callback adds, then removes it from the URL. */
export function useOAuthNotice() {
  const [params, setParams] = useSearchParams();
  const gmail = params.get('gmail');

  useEffect(() => {
    if (!gmail) return;
    if (NOTICES[gmail]) toast(NOTICES[gmail], { icon: '⚠️', duration: 8000 });
    const next = new URLSearchParams(params);
    next.delete('gmail');
    setParams(next, { replace: true });
  }, [gmail, params, setParams]);
}
