import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local dev server proxying API and generated outputs to our standalone backend
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3210',
        changeOrigin: true,
      },
      '/outputs': {
        target: 'http://127.0.0.1:3210',
        changeOrigin: true,
      },
    },
  },
});
