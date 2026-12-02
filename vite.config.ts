import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Local dev server + built-in NAI API proxy to avoid browser CORS issues
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api/nai': {
        target: 'https://image.novelai.net',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/nai/, ''),
      },
    },
  },
});
