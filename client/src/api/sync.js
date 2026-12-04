import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { meKey } from './auth';
import { applicationsKey } from './applications';
import { api, getErrorMessage } from './client';

export const syncStatusKey = ['sync', 'status'];

export function useSyncStatus({ enabled = true } = {}) {
  return useQuery({
    queryKey: syncStatusKey,
    queryFn: async () => (await api.get('/sync/status')).data,
    enabled,
    // Poll while a sync (e.g. the scheduled one) is running.
    refetchInterval: (query) => (query.state.data?.syncInProgress ? 5000 : false),
  });
}

function summarize(r) {
  if (r.newEmails === 0) return 'Sync complete: no new emails.';
  const parts = [
    `${r.newEmails} new email${r.newEmails === 1 ? '' : 's'}`,
    `${r.created} added`,
    `${r.updated} updated`,
    `${r.skipped} skipped`,
  ];
  if (r.errors) parts.push(`${r.errors} failed`);
  return `Sync complete: ${parts.join(', ')}.`;
}

export function useSyncNow() {
  const qc = useQueryClient();
  return useMutation({
    // A first sync can scan months of mail, so allow far longer than the default timeout.
    mutationFn: async () => (await api.post('/sync/gmail', null, { timeout: 10 * 60_000 })).data,
    onSuccess: (result) => {
      if (result.errors) toast(summarize(result), { icon: '⚠️', duration: 8000 });
      else toast.success(summarize(result), { duration: 6000 });
    },
    onError: (err) => toast.error(getErrorMessage(err), { duration: 8000 }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: syncStatusKey });
      qc.invalidateQueries({ queryKey: applicationsKey });
      qc.invalidateQueries({ queryKey: meKey });
    },
  });
}
