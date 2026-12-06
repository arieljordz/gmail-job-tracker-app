import { useQuery, useQueryClient } from '@tanstack/react-query';
import { meKey } from './auth';
import { api } from './client';
import { syncStatusKey } from './sync';

// Kept apart from the applications keys so editing an application doesn't refetch emails from Gmail.
const emailKey = (applicationId, eventId) => ['email', applicationId, eventId];

/** Error codes that are final for this email: retrying won't help. */
const FINAL_CODES = new Set(['GMAIL_NOT_CONNECTED', 'GMAIL_REAUTH_REQUIRED', 'EMAIL_NOT_FOUND', 'GMAIL_API_DISABLED', 'GMAIL_CLIENT_MISMATCH', 'NO_EMAIL']);

/**
 * Full email behind a Gmail timeline event, fetched live from Gmail only when
 * `enabled`. Cached in memory for this tab only; never written to storage.
 */
export function useEventEmail(applicationId, eventId, { enabled }) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: emailKey(applicationId, eventId),
    queryFn: async () => {
      try {
        return (await api.get(`/applications/${applicationId}/events/${eventId}/email`)).data.email;
      } catch (err) {
        // The server disconnected Gmail; refresh what the rest of the app shows about it.
        if (err?.response?.data?.error?.code === 'GMAIL_REAUTH_REQUIRED') {
          qc.invalidateQueries({ queryKey: meKey });
          qc.invalidateQueries({ queryKey: syncStatusKey });
        }
        throw err;
      }
    },
    enabled,
    staleTime: Infinity,
    gcTime: 30 * 60 * 1000,
    retry: (count, err) => !FINAL_CODES.has(err?.response?.data?.error?.code) && err?.response?.status !== 429 && count < 1,
  });
}
