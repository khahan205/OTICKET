import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // Every request starting with /api is forwarded to the backend (port 3000)
    proxy: { '/api': 'http://localhost:3000' },
  },
});
