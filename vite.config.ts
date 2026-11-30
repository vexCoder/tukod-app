import {readdirSync} from 'node:fs';
import {defineConfig} from 'vite-plus';

// apps/web is laid out as bulletproof-react lays out a React app
// (https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md):
// code flows one way, from the shared layers to the features to the app,
// and no feature imports another. Its lint overrides below hold it to that.
const WEB = 'apps/web/src';
const features = new URL(`./${WEB}/features`, import.meta.url);
const WEB_FEATURES = readdirSync(features, {withFileTypes: true})
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name);
/** The layers every feature may use; `testing` has its own rule. */
const WEB_SHARED = ['api', 'components', 'hooks', 'lib', 'stores', 'utils'];
interface ImportPattern {
  group: string[];
  message: string;
}
const NO_FEATURES: ImportPattern = {
  group: ['@/features/**'],
  message:
    'Shared code imports no feature: move what it needs down into a shared layer.',
};
const NO_APP: ImportPattern = {
  group: ['@/app', '@/app/**'],
  message:
    'Only src/app imports from src/app: code flows from the shared layers to the features to the app.',
};

/** Fails the imports `patterns` name. */
function restrictImports(
  ...patterns: ImportPattern[]
): ['error', {patterns: ImportPattern[]}] {
  return ['error', {patterns}];
}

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
    overrides: [
      // Each apps/web feature imports no other feature, and nothing from
      // src/app.
      ...WEB_FEATURES.map(feature => ({
        files: [`${WEB}/features/${feature}/**`],
        rules: {
          'no-restricted-imports': restrictImports(
            {
              group: ['@/features/**', `!@/features/${feature}/**`],
              message:
                'A feature imports no other feature: move what both need into a shared layer (src/api, src/components, src/hooks, src/utils…), or compose the two in src/app.',
            },
            NO_APP,
            // A feature's files sit at most two folders deep, like
            // components/board/, so three steps up leaves the feature.
            {
              group: ['../../../*', '../../../**'],
              message:
                'A feature reaches outside itself only through @/…, so the rules above see it.',
            },
          ),
        },
      })),
      // apps/web's shared layers import no feature, and nothing from src/app.
      {
        files: WEB_SHARED.map(layer => `${WEB}/${layer}/**`),
        rules: {
          'no-restricted-imports': restrictImports(NO_FEATURES, NO_APP),
        },
      },
      // Its test helpers import no feature either. They render the whole
      // app, as bulletproof-react's own do, so they may import src/app.
      {
        files: [`${WEB}/testing/**`],
        rules: {
          'no-restricted-imports': restrictImports(NO_FEATURES),
        },
      },
    ],
  },
});
