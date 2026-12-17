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
      // TypeScript rules
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      // Allow any in test files and for specific internal patterns
      '@typescript-eslint/no-explicit-any': 'error',
      // Non-null assertions are permitted: viem/drizzle generics legitimately
      // need them where types are structurally correct but not provable.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/prefer-nullish-coalescing': 'error',
      '@typescript-eslint/prefer-optional-chain': 'error',
      '@typescript-eslint/no-unnecessary-type-assertion': 'error',

      // General code quality rules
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

      // React Hooks rules
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',

      // React Refresh rules
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],

      // Stylistic overrides
      '@stylistic/comma-dangle': ['error', 'always-multiline'],
      '@stylistic/object-curly-spacing': ['error', 'always'],
      '@stylistic/brace-style': 'off', // Conflicts with auto-fix
      '@stylistic/operator-linebreak': 'off', // Conflicts with auto-fix
      '@stylistic/arrow-parens': 'off', // Conflicts with auto-fix
      '@stylistic/multiline-ternary': 'off', // Conflicts with auto-fix
      '@stylistic/jsx-one-expression-per-line': 'off', // Conflicts with auto-fix

      // Performance related rules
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
    // Type-aware rule for non-test TypeScript under src/ (.tsx and
    // __tests__ are out): a Promise that is neither awaited nor handled is a
    // silently dropped job — fire-and-forget work must say so with `void`.
    // This is the one rule that consumes the type information
    // parserOptions.project (above) already pays for.
    files: ['src/**/*.ts'],
    ignores: ['src/**/__tests__/**'],
    rules: {
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  {
    // Console allowlist: files where console output IS the interface.
    // CLI entry points print startup banners and command UX; the rpc
    // integration test states it runs on mocked responses.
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
    // localStorage guard: application code must not touch localStorage raw.
    // Every storage owner routes through the guarded helpers in
    // util/storageAccess.ts — reads are try/catch and degrade to
    // null/absent, writes are best-effort and swallow quota/private-mode
    // failures — so a full or storage-blocked browser degrades gracefully
    // instead of crashing the app (see util/storageKeys.ts for the key
    // manifest every owner imports its key constant from).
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
    // localStorage allowlist — the only two files that legitimately touch
    // localStorage raw. storageAccess.ts IS the guarded helper; backupRestore
    // enumerates localStorage.length/key(i) for the backup scan (no helper
    // covers enumeration) and its per-key restore loop must catch each
    // write's own error to report it, which writeStorageItem's boolean
    // would swallow.
    files: ['src/services/backupRestore.ts', 'src/util/storageAccess.ts'],
    rules: {
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
    },
  },
  {
    // Test fixtures legitimately widen types to fake viem/drizzle surfaces;
    // `as any` stays visible as a warning there but never blocks CI. Source
    // code (src/**) is held to the strict no-any error.
    files: ['tests/**', 'src/util/__tests__/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  // Runtime boundaries, enforced instead of documented. The repo runs two
  // module graphs (browser + Node) out of one src/ tree, and mixing them is
  // the failure mode that has broken the vite.config build and dragged the
  // browser RPC graph into the backend more than once. These rules make a
  // violation a lint error at the import site.
  {
    // Browser/leaf modules. `services/[a-z]*` is the frontend-hook half of
    // the mixed services directory (PascalCase services are backend-owned
    // and listed in the backend zone below); `util/**` is the single shared
    // helpers directory. Both must never reach a server module — including
    // by RELATIVE path, which is how a former utils/serialization.ts once
    // smuggled the pino logger in. The lowercase backend files in services/
    // are excluded explicitly. `config/**` is shared pure data/config (chain
    // registry, RPC fallbacks, curated lists) imported by BOTH module graphs
    // — it gets the same browser-safe treatment as util/**, so a server
    // import there can never leak into the browser bundle through the
    // backend's own imports of it.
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
      // Lowercase backend modules under src/services match the browser glob
      // above by name: list each one here AND in the backend zone below, or
      // their database/logger imports fail no-restricted-imports.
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
      // Config files not in tsconfig
      'eslint.config.mjs',
      'prettier.config.mjs',
      'vite.config.ts',
      'drizzle.config.ts',
      // Examples
      'examples/**',
    ],
  },
];
