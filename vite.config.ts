import { defineConfig } from 'vite-plus';

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  staged: {
    '*': 'vp check --fix',
  },
  fmt: {
    ignorePatterns: [
      'dist/**',
      '_site/**',
      '.gh-pages-worktrees/**',
      'app/**',
      'assets/**',
      'utils/**',
      'public/**',
    ],
    singleQuote: true,
    semi: true,
    tabWidth: 2,
    printWidth: 100,
    trailingComma: 'es5',
    sortPackageJson: false,
  },
  lint: {
    ignorePatterns: [
      'dist/**',
      '_site/**',
      '.gh-pages-worktrees/**',
      'app/**',
      'assets/**',
      'utils/**',
      'public/**',
    ],
    plugins: ['typescript', 'unicorn', 'oxc'],
    categories: {
      correctness: 'error',
      suspicious: 'warn',
      perf: 'warn',
    },
    options: {
      typeAware: true,
      typeCheck: true,
    },
    rules: {
      // Common rules
      eqeqeq: ['error', 'always'],
      'no-var': 'error',
      'prefer-const': 'error',
      'no-debugger': 'error',
      'no-console': ['warn', { allow: ['warn', 'error', 'info'] }],
      curly: ['error', 'multi-line'],

      // TypeScript rules
      'typescript/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      'typescript/no-explicit-any': 'error',
      'typescript/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'typescript/no-non-null-assertion': 'warn',
      'typescript/no-floating-promises': 'error',
    },
    overrides: [
      {
        files: ['**/*.test.ts'],
        rules: {
          'typescript/no-non-null-assertion': 'off',
        },
      },
    ],
  },
});
