import js from '@eslint/js';
import prettierRecommended from 'eslint-plugin-prettier/recommended';
import importPlugin from 'eslint-plugin-import';
import jest from 'eslint-plugin-jest';
import security from 'eslint-plugin-security';
import globals from 'globals';

export default [
  { ignores: ['bin/**', 'coverage/**', '**/.*'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  importPlugin.flatConfigs.recommended,
  jest.configs['flat/recommended'],
  security.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      // require, __dirname and the jest object do not exist in ES modules
      globals: { ...globals.nodeBuiltin, jest: 'off' },
    },
    settings: {
      'import/resolver': { node: { extensions: ['.mjs', '.js', '.json'] } },
    },
    rules: {
      // Likely bugs
      'array-callback-return': ['error', { allowImplicit: true }],
      'block-scoped-var': 'error',
      'default-case': 'error',
      'default-param-last': 'error',
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'guard-for-in': 'error',
      'no-await-in-loop': 'error',
      'no-bitwise': 'error',
      'no-caller': 'error',
      'no-console': 'error',
      'no-eval': 'error',
      'no-extend-native': 'error',
      'no-implied-eval': 'error',
      'no-iterator': 'error',
      'no-loop-func': 'error',
      'no-new': 'error',
      'no-new-func': 'error',
      'no-new-wrappers': 'error',
      'no-proto': 'error',
      'no-param-reassign': [
        'error',
        {
          props: true,
          ignorePropertyModificationsFor: ['acc', 'accumulator', 'e', 'ctx', 'req', 'request', 'res', 'response'],
        },
      ],
      'no-restricted-globals': ['error', 'isFinite', 'isNaN'],
      'no-restricted-syntax': ['error', 'ForInStatement', 'ForOfStatement', 'LabeledStatement', 'WithStatement'],
      'no-return-assign': ['error', 'always'],
      'no-return-await': 'error',
      'no-self-compare': 'error',
      'no-sequences': 'error',
      'no-shadow': 'error',
      'no-template-curly-in-string': 'error',
      'no-throw-literal': 'error',
      'no-unused-expressions': 'error',
      'no-unused-vars': ['error', { args: 'after-used', caughtErrors: 'none', ignoreRestSiblings: true }],
      'no-use-before-define': 'error',
      'no-var': 'error',
      'prefer-const': ['error', { destructuring: 'all' }],
      'prefer-promise-reject-errors': 'error',
      radix: 'error',

      // Modules
      'import/extensions': ['error', 'ignorePackages', { js: 'always' }],
      'import/first': 'error',
      'import/no-cycle': 'error',
      'import/no-duplicates': 'error',
      'import/no-extraneous-dependencies': ['error', { devDependencies: ['tests/**', '**/*.test.js', 'eslint.config.js'] }],
      'import/no-mutable-exports': 'error',
      'import/no-self-import': 'error',
      'import/no-unresolved': ['error', { caseSensitive: true }],

      'jest/expect-expect': 'off',
      'security/detect-object-injection': 'off',
    },
  },
  // Must stay last: turns off the rules that conflict with Prettier.
  prettierRecommended,
];
