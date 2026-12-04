import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    strictPort: true,
    host: '127.0.0.1',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8082',
      },
      '/ws': {
        target: 'ws://127.0.0.1:8082',
        ws: true,
      },
      '/stream': {
        target: 'ws://127.0.0.1:8082',
        ws: true,
      }
    }
  }
});
