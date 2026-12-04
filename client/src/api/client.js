import axios from 'axios';

/**
 * Shared Axios instance. Requests go to same-origin /api (proxied by Vite in
 * development) and include cookies for the session added in Milestone 2.
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? '/api',
  withCredentials: true,
  timeout: 15_000,
});

/** Normalises the server's { error: { message, code } } shape. */
export function getErrorMessage(err) {
  return err?.response?.data?.error?.message ?? err?.message ?? 'Unexpected error';
}
