import { useMutation, useQueryClient } from '@tanstack/react-query';
import { applicationsKey } from './applications';
import { meKey } from './auth';
import { api } from './client';

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (settings) => (await api.patch('/account/settings', settings)).data.user,
    onSuccess: (user) => {
      qc.setQueryData(meKey, user);
      // Follow-up highlights and dashboard counts depend on the setting.
      qc.invalidateQueries({ queryKey: applicationsKey });
    },
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete('/account', { data: { confirm: 'DELETE' } }),
    onSuccess: () => {
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      qc.setQueryData(meKey, null);
    },
  });
}
