import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In development, /api is proxied to the Express server so the browser sees a
// single origin (simplifies httpOnly cookie sessions in Milestone 2).
export default defineConfig(({ mode }) => {
  // API_PROXY_TARGET comes from client/.env. It has no VITE_ prefix, so it is
  // only read here and never bundled into the client.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': {
          target: env.API_PROXY_TARGET || 'http://localhost:5000',
          changeOrigin: false,
        },
      },
    },
  };
});
