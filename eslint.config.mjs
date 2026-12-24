import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import stylistic from '@stylistic/eslint-plugin';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default [
  js.configs.recommended,
  ...tseslint.configs.recommended,
  stylistic.configs.customize({
    indent: 2,
    quotes: 'single',
    semi: true,
    jsx: true,
  }),
  {
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: import.meta.dirname,
        sourceType: 'module',
        ecmaVersion: 2024,
        globals: {
          console: 'readonly',
          process: 'readonly',
          Buffer: 'readonly',
          __dirname: 'readonly',
          __filename: 'readonly',
          module: 'readonly',
          require: 'readonly',
          global: 'readonly',
          window: 'readonly',
          document: 'readonly',
          fetch: 'readonly',
          setTimeout: 'readonly',
          clearTimeout: 'readonly',
          setInterval: 'readonly',
          clearInterval: 'readonly',
        },
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/prefer-nullish-coalescing': 'error',
      '@typescript-eslint/prefer-optional-chain': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',

      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'error',
      'no-alert': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'prefer-const': 'error',
      'no-var': 'error',
      'prefer-arrow-callback': 'error',
      'prefer-template': 'error',
      'object-shorthand': 'error',

      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',

      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],

      '@stylistic/comma-dangle': ['error', 'always-multiline'],
      '@stylistic/object-curly-spacing': ['error', 'always'],
      '@stylistic/brace-style': 'off',
      '@stylistic/operator-linebreak': 'off',
      '@stylistic/arrow-parens': 'off',
      '@stylistic/multiline-ternary': 'off',
      '@stylistic/jsx-one-expression-per-line': 'off',

      'no-loop-func': 'error',
      'no-inner-declarations': 'error',
      'no-return-assign': 'error',
      'no-sequences': 'error',
      'no-unused-expressions': 'error',
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/__tests__/**'],
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  {
    files: [
      'src/cli.ts',
      'src/server.ts',
      'tests/integration/rpc.test.ts',
    ],
    rules: {
      'no-console': 'off',
    },
  },
  {
    files: ['src/**'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'localStorage',
          message:
            'Raw localStorage reference outside the guarded modules. Route access through the helpers in util/storageAccess.ts (try/catch read -> null, silent best-effort write); a new key/prefix constant belongs in util/storageKeys.ts.',
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'localStorage',
          message:
            'Raw localStorage member access outside the guarded modules. Route access through the helpers in util/storageAccess.ts (try/catch read -> null, silent best-effort write); a new key/prefix constant belongs in util/storageKeys.ts.',
        },
        {
          object: 'globalThis',
          property: 'localStorage',
          message:
            'Raw localStorage member access outside the guarded modules. Route access through the helpers in util/storageAccess.ts (try/catch read -> null, silent best-effort write); a new key/prefix constant belongs in util/storageKeys.ts.',
        },
      ],
    },
  },
  {
    files: ['src/services/backupRestore.ts', 'src/util/storageAccess.ts'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
    },
  },
  {
    files: ['tests/**', 'src/util/__tests__/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    files: [
      'src/views/**/*.{ts,tsx}',
      'src/components/**/*.{ts,tsx}',
      'src/util/**/*.{ts,tsx}',
      'src/config/**/*.{ts,tsx}',
      'src/hooks/**/*.{ts,tsx}',
      'src/services/[a-z]*.ts',
      'src/services/[a-z]*/**/*.{ts,tsx}',
      'src/index.tsx',
      'src/themePreference.ts',
    ],
    ignores: [
      'src/services/providerCeilings.ts',
      'src/services/selfDestruct.ts',
      'src/services/browseCache.ts',
      'src/services/reorgReconciler.ts',
      'src/services/contractSource/**',
      'src/services/eventIndexing/**',
      'src/services/addressScan/**',
      'src/util/__tests__/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/database/*',
                '@/server/*',
                '@/routes/*',
                '@/mcp/*',
                '@/api-app',
                '**/database/*',
                '**/server/*',
                '**/routes/*',
                '**/mcp/*',
                '**/api-app',
              ],
              message:
                'Browser/leaf code must not import server-only modules (database, logger, routes, MCP) — by alias or relative path.',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/server.ts',
      'src/api-app.ts',
      'src/server/**/*.ts',
      'src/routes/**/*.ts',
      'src/database/**/*.ts',
      'src/middleware/**/*.ts',
      'src/mcp/**/*.ts',
      'src/services/*Service.ts',
      'src/services/RpcManager.ts',
      'src/services/providerCeilings.ts',
      'src/services/selfDestruct.ts',
      'src/services/reorgReconciler.ts',
      'src/services/contractSource/**',
      'src/services/eventIndexing/**',
      'src/services/addressScan/**',
      'src/cli.ts',
      'src/cliArgs.ts',
      'src/startupChecks.ts',
      'src/uninstall.ts',
      'src/staticAssets.ts',
      'src/version.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/util/realTimeData',
                '@/util/callTraceRpc',
                '@/util/stateDiffRpc',
                '@/util/opcodeTraceRpc',
                '@/util/contractInteraction',
                '@/util/rpcConfigService',
                '@/util/http',
                '@/util/apiBase',
                '@/hooks/*',
                '@/views/*',
                '@/components/*',
                'react',
                'react-dom',
                'react/jsx-runtime',
              ],
              message:
                'Node/backend code must not import the browser RPC graph, the frontend HTTP layer, or React (it breaks server bundling and the vite.config build).',
            },
          ],
        },
      ],
    },
  },
  {
    ignores: [
      'scripts/**',
      'dist/**',
      'build/**',
      'node_modules/**',
      'coverage/**',
      '*.min.js',
      '*.min.css',
      '.git/**',
      '.DS_Store',
      'Thumbs.db',
      '*.log',
      '.env*',
      'data/**',
      'eslint.config.mjs',
      'prettier.config.mjs',
      'vite.config.ts',
      'drizzle.config.ts',
      'examples/**',
    ],
  },
];
