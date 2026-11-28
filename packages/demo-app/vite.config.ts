import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/demo/',
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api': 'http://localhost:4100',
      '/demo-api': 'http://localhost:4100',
      '/_devproxy': {
        target: 'http://localhost:4100',
        ws: true,
      },
    },
  },
});
