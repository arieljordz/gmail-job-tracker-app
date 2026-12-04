import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { api, getErrorMessage } from './client';

export const meKey = ['auth', 'me'];

/** Current user, or null when signed out. */
export function useMe() {
  return useQuery({
    queryKey: meKey,
    queryFn: async () => {
      try {
        const res = await api.get('/auth/me');
        return res.data.user;
      } catch (err) {
        if (err?.response?.status === 401) return null;
        throw err;
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Full-page navigation: the OAuth flow is a chain of server redirects. */
export function startGoogleSignIn() {
  window.location.assign(`${api.defaults.baseURL}/auth/google`);
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      qc.setQueryData(meKey, null);
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}

export function useDisconnectGmail() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.delete('/auth/gmail')).data.user,
    onSuccess: (user) => {
      qc.setQueryData(meKey, user);
      toast.success('Gmail disconnected and access revoked');
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });
}
