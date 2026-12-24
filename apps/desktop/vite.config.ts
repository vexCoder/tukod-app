import {defineConfig} from 'vite-plus';

// Electron main and preload only. The UI is @tukod/web: its build is copied
// into dist/renderer, and in dev mode the window loads its dev server instead.
export default defineConfig({
  pack: [
    {
      entry: {index: 'src/main/index.ts'},
      outDir: 'dist/main',
      format: ['esm'],
      platform: 'node',
      sourcemap: true,
      deps: {neverBundle: ['electron']},
      clean: ['dist/main', 'dist/renderer'],
      copy: [
        {from: '../web/dist', to: 'dist', rename: 'renderer'},
        {from: 'build/icon.ico', to: 'dist/main'},
      ],
    },
    {
      entry: {index: 'src/preload/index.ts'},
      outDir: 'dist/preload',
      format: ['cjs'],
      platform: 'node',
      sourcemap: true,
      // A sandboxed preload can only load `electron` itself.
      deps: {neverBundle: ['electron'], alwaysBundle: [/^electron-trpc\//]},
    },
  ],
});
