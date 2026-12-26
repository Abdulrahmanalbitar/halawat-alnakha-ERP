import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// base './' so the build runs from any static host (GitHub Pages, artifact, local file server)
export default defineConfig({
  base: './',
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1600 },
});
