// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'dist-e2e/',
      'coverage/',
      'public/',
      'node_modules/',
      'test-results/',
      'playwright-report/',
      '.wrangler/',
    ],
  },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        project: [
          './tsconfig.json',
          './tsconfig.test.json',
          './tsconfig.node.json',
          './tsconfig.e2e.json',
        ],
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // Browser game code
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: globals.browser },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // Hot render/update loops: avoid accidental floating promises
      '@typescript-eslint/no-floating-promises': 'error',
      'no-console': ['warn', { allow: ['info', 'warn', 'error'] }],
    },
  },

  // Node tooling (configs, scripts)
  {
    files: ['*.config.{js,ts}', 'scripts/**/*.{js,ts}', 'tests/**/*.ts'],
    languageOptions: { globals: globals.node },
  },

  // Must be last: turns off rules that conflict with Prettier
  prettier,
);
