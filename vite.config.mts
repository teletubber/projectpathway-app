import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// base './' so the built files load from the app:// protocol inside Electron.
export default defineConfig({
  base: './',
  plugins: [react()],
  // A desktop app loads from disk, so one larger bundle is fine.
  build: { chunkSizeWarningLimit: 2500 },
  server: { port: 5173, strictPort: true, headers: isolationHeaders },
  preview: { headers: isolationHeaders },
});
