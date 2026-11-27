import { defineConfig } from 'vite-plus';

export default defineConfig({
  fmt: {
    ignorePatterns: ['**/dist/**'],
    singleQuote: true,
    semi: true,
  },
  lint: {
    ignorePatterns: ['**/dist/**'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
  },
});
