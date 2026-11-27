import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

export default defineConfig({
  // Relative asset paths so Electron can load the build from disk.
  base: './',
  plugins: [react()],
  server: {
    // Fixed port: the desktop app's dev mode loads this URL.
    port: 5173,
    strictPort: true,
  },
});
