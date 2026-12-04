import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import toast, { Toaster } from 'react-hot-toast';
import { meKey } from './api/auth';
import { api, getErrorMessage } from './api/client';
import App from './App';
import './index.css';

const queryClient = new QueryClient({
  // Pages show their own error state when nothing has loaded; a failed background
  // refresh of data already on screen would otherwise go unnoticed.
  queryCache: new QueryCache({
    onError: (err, query) => {
      if (query.state.data !== undefined && err?.response?.status !== 401) {
        toast.error(`Couldn't refresh: ${getErrorMessage(err)}`, { id: 'refresh-error' });
      }
    },
  }),
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
  },
});

// Session expired or revoked mid-use: drop the user so RequireAuth sends them to sign in.
api.interceptors.response.use(undefined, (err) => {
  const url = err?.config?.url ?? '';
  if (err?.response?.status === 401 && !url.startsWith('/auth/') && queryClient.getQueryData(meKey)) {
    toast.error('Your session has expired. Please sign in again.', { id: 'session-expired' });
    queryClient.setQueryData(meKey, null);
  }
  return Promise.reject(err);
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster
          position="bottom-right"
          toastOptions={{
            className: 'text-sm dark:!bg-slate-800 dark:!text-slate-100',
            error: { duration: 6000 },
          }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
