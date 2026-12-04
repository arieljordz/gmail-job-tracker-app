import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './client';

export const applicationsKey = ['applications'];

/** Drops empty values so they don't reach the query string. */
function cleanParams(params) {
  return Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
}

export function useApplications(params) {
  const cleaned = cleanParams(params);
  return useQuery({
    queryKey: [...applicationsKey, 'list', cleaned],
    queryFn: async () => (await api.get('/applications', { params: cleaned })).data,
    placeholderData: keepPreviousData,
  });
}

function useInvalidatingMutation(mutationFn) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => qc.invalidateQueries({ queryKey: applicationsKey }),
  });
}

export function useCreateApplication() {
  return useInvalidatingMutation(async (body) => (await api.post('/applications', body)).data.application);
}

export function useUpdateApplication() {
  return useInvalidatingMutation(async ({ id, ...body }) => (await api.patch(`/applications/${id}`, body)).data.application);
}

export function useDeleteApplication() {
  return useInvalidatingMutation(async (id) => {
    await api.delete(`/applications/${id}`);
    return id;
  });
}
