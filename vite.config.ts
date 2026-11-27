import {defineConfig} from 'vite-plus';

// Style follows Google's gts (https://github.com/google/gts), copied here
// rather than installed.
export default defineConfig({
  // gts's .prettierrc.json, plus Prettier's defaults it relies on.
  fmt: {
    ignorePatterns: ['**/dist/**'],
    printWidth: 80,
    semi: true,
    singleQuote: true,
    trailingComma: 'all',
    bracketSpacing: false,
    arrowParens: 'avoid',
  },

  lint: {
    ignorePatterns: ['**/dist/**'],
    plugins: ['eslint', 'typescript', 'unicorn', 'oxc', 'vitest'],
    // Stands in for gts's @eslint/js recommended set.
    categories: {correctness: 'error'},
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      // gts's own rules
      'block-scoped-var': 'error',
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'prefer-arrow-callback': 'error',
      // gts bans describe.only / it.only
      'vitest/no-focused-tests': 'error',
      'typescript/array-type': ['error', {default: 'array-simple'}],
      'typescript/ban-ts-comment': 'warn',
      'typescript/no-floating-promises': 'error',

      // typescript-eslint's recommended set, which gts extends
      'typescript/no-array-constructor': 'error',
      'typescript/no-duplicate-enum-values': 'error',
      'typescript/no-explicit-any': 'error',
      'typescript/no-extra-non-null-assertion': 'error',
      'typescript/no-misused-new': 'error',
      'typescript/no-namespace': 'error',
      'typescript/no-non-null-asserted-optional-chain': 'error',
      'typescript/no-this-alias': 'error',
      'typescript/no-unnecessary-type-constraint': 'error',
      'typescript/no-unsafe-declaration-merging': 'error',
      'typescript/no-unsafe-function-type': 'error',
      'typescript/no-wrapper-object-types': 'error',
      'typescript/prefer-as-const': 'error',
      'typescript/prefer-namespace-keyword': 'error',
      'typescript/triple-slash-reference': 'error',
      'no-unused-vars': 'error',
      'no-unused-expressions': 'error',

      // Rules gts turns off
      'typescript/no-empty-object-type': 'off',
      'typescript/no-require-imports': 'off',
      'typescript/no-non-null-assertion': 'off',
    },
  },
});
