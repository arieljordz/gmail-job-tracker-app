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

// ---- board, detail, history ------------------------------------------------

export const boardKey = [...applicationsKey, 'board'];
export const applicationKey = (id) => [...applicationsKey, 'detail', id];
export const eventsKey = (id) => [...applicationsKey, 'events', id];

/** Every application (up to the server's limit) for the Kanban board. */
export function useBoard() {
  return useQuery({
    queryKey: boardKey,
    queryFn: async () => (await api.get('/applications/board')).data,
  });
}

export function useApplication(id) {
  return useQuery({
    queryKey: applicationKey(id),
    queryFn: async () => (await api.get(`/applications/${id}`)).data.application,
    enabled: Boolean(id),
    retry: (count, err) => err?.response?.status !== 404 && count < 2,
  });
}

export function useApplicationEvents(id) {
  return useQuery({
    queryKey: eventsKey(id),
    queryFn: async () => (await api.get(`/applications/${id}/events`)).data.events,
    enabled: Boolean(id),
  });
}

/**
 * Changes status with an optimistic update of the board and the detail view;
 * both are rolled back if the server rejects the change.
 */
export function useChangeStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }) => (await api.patch(`/applications/${id}/status`, { status })).data.application,
    onMutate: async ({ id, status }) => {
      await Promise.all([qc.cancelQueries({ queryKey: boardKey }), qc.cancelQueries({ queryKey: applicationKey(id) })]);
      const previousBoard = qc.getQueryData(boardKey);
      const previousApp = qc.getQueryData(applicationKey(id));
      const updatedAt = new Date().toISOString();
      if (previousBoard) {
        qc.setQueryData(boardKey, {
          ...previousBoard,
          items: previousBoard.items.map((a) => (a.id === id ? { ...a, status, updatedAt } : a)),
        });
      }
      if (previousApp) qc.setQueryData(applicationKey(id), { ...previousApp, status, updatedAt });
      return { id, previousBoard, previousApp };
    },
    onError: (_err, _vars, context) => {
      if (context?.previousBoard) qc.setQueryData(boardKey, context.previousBoard);
      if (context?.previousApp) qc.setQueryData(applicationKey(context.id), context.previousApp);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: applicationsKey }),
  });
}
