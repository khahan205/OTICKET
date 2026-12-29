import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // /api -> Node backend (port 3000); /jx -> Java service (java/oticket-service, port 8080, optional)
    proxy: { '/api': 'http://localhost:3000', '/jx': 'http://localhost:8080' },
  },
});
