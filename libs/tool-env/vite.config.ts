import {defineConfig} from 'vite-plus';

export default defineConfig({
  pack: {
    entry: ['src/index.ts'],
    format: ['esm'],
    platform: 'neutral',
    outExtensions: () => ({js: '.mjs', dts: '.d.mts'}),
    dts: true,
    sourcemap: true,
  },
});
