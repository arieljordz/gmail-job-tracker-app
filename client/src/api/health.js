import { useQuery } from '@tanstack/react-query';
import { api } from './client';

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: async () => {
      // 503 still carries a useful body ({ status: 'degraded', db }).
      const res = await api.get('/health', { validateStatus: (s) => s === 200 || s === 503 });
      return res.data;
    },
    refetchInterval: 30_000,
    retry: false,
  });
}
