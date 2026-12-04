import { useQuery } from '@tanstack/react-query';
import { applicationsKey } from './applications';
import { api } from './client';

// Under the applications key, so any application change refreshes the dashboard.
export const statsKey = [...applicationsKey, 'stats'];

export function useStats() {
  return useQuery({
    queryKey: statsKey,
    queryFn: async () => (await api.get('/stats')).data,
  });
}
