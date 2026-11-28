import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/_inspector/',
  plugins: [react(), tailwindcss()],
  server: {
    port: 4101,
    proxy: {
      '/_devproxy': {
        target: 'http://localhost:4100',
        ws: true,
      },
    },
  },
});
