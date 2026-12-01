// Lint for the whole monorepo, run from the root by `pnpm lint` (with dependency-cruiser, see .dependency-cruiser.mjs).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const drizzleOnlyInData = {
  group: ['drizzle-orm', 'drizzle-orm/*'],
  message:
    'drizzle-orm is allowed only in *.repository.ts, *.queries.ts and apps/api/src/common/db (ADR-011 Модули и собственост на данните).',
};

export default tseslint.config(
  // `.e2e-*`: the temporary api builds of the e2e tests (inside apps/api, at the depth of dist).
  // `e2e-results`, `test-results`: the files of the Playwright runs (INV-94).
  {
    ignores: ['**/dist/**', '**/.e2e-*/**', '**/node_modules/**', 'fixtures/**', '.claude/**', 'e2e-results/**', 'test-results/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/ban-ts-comment': 'error',
    },
  },
  // ADR-011 "Как се проверява": drizzle-orm (and with it raw SQL) only in *.repository.ts, *.queries.ts and common/db.
  {
    files: ['apps/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [drizzleOnlyInData] }] },
  },
  // ADR-001 "2. Слоеве": Supabase only in apps/web/src/shared/auth, for the login.
  {
    files: ['apps/web/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    ignores: ['apps/web/src/shared/auth/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            drizzleOnlyInData,
            {
              group: ['@supabase/*'],
              message: 'Supabase is allowed only in apps/web/src/shared/auth, for the login (ADR-001 Frontend архитектура, 2.).',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/api/src/**/*.repository.ts', 'apps/api/src/**/*.queries.ts', 'apps/api/src/common/db/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
