import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { speechVitePlugin } from './server/speechMiddleware.js';

export default defineConfig({
  plugins: [react(), speechVitePlugin()],
  server: { host: true, allowedHosts: true },
  preview: { host: true, port: 3000, allowedHosts: true },
});
