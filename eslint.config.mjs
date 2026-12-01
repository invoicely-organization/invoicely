// Lint for the whole monorepo, run from the root by `pnpm lint` (with dependency-cruiser, see .dependency-cruiser.mjs).
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const drizzleOnlyInData = {
  group: ['drizzle-orm', 'drizzle-orm/*'],
  message:
    'drizzle-orm is allowed only in *.repository.ts, *.queries.ts and apps/api/src/common/db (ADR-011 Модули и собственост на данните).',
};

const supabaseOnlyInAuth = {
  group: ['@supabase/*'],
  message: 'Supabase is allowed only in apps/web/src/shared/auth, for the login (ADR-001 Frontend архитектура, 2.).',
};

// INV-100 "Вид и компоненти": Radix only through the shadcn components of apps/web/src/shared/ui.
const radixOnlyInSharedUi = {
  group: ['@radix-ui/*'],
  message: 'Import the component from apps/web/src/shared/ui (shadcn/ui), not @radix-ui/* directly (INV-100, ADR-001 1.).',
};

// INV-100 "Вид и компоненти": no arbitrary values in Tailwind classes outside apps/web/src/shared/ui (w-[13px],
// bg-[#f97316], w-(--x), [mask-type:alpha]). The sizes come from the Tailwind scale and everything else from the tokens
// of the theme (apps/web/src/shared/ui/theme.css); a new size or colour is a new token there.
const CLASS_HELPERS = new Set(['cn', 'clsx', 'cva', 'twMerge']);
const isArbitrary = (cls) => cls.includes('[') || /[\w-]-\(/.test(cls);
const noArbitraryTailwindValues = {
  meta: {
    type: 'problem',
    docs: { description: 'Tailwind classes use the scale and the theme tokens, never an arbitrary value.' },
    schema: [],
    messages: {
      arbitrary:
        'Arbitrary value in the Tailwind class "{{cls}}": use a token of the theme (apps/web/src/shared/ui/theme.css) or the Tailwind scale instead, e.g. w-4, mt-2, bg-primary, text-muted-foreground, rounded-lg. A new size or colour is added as a token in the theme.',
    },
  },
  create(context) {
    function inClassContext(node) {
      for (const a of context.sourceCode.getAncestors(node).reverse()) {
        if (a.type === 'JSXAttribute') return a.name.type === 'JSXIdentifier' && ['className', 'class'].includes(a.name.name);
        if (a.type === 'CallExpression') return a.callee.type === 'Identifier' && CLASS_HELPERS.has(a.callee.name);
      }
      return false;
    }
    function check(node, text) {
      if (!inClassContext(node)) return;
      for (const cls of text.split(/\s+/).filter(Boolean)) {
        if (isArbitrary(cls)) context.report({ node, messageId: 'arbitrary', data: { cls } });
      }
    }
    return {
      Literal(node) {
        if (typeof node.value === 'string') check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

// One plugin object for every block that uses it (ESLint refuses two different objects under one name).
const invoicelyPlugin = { rules: { 'no-arbitrary-tailwind-values': noArbitraryTailwindValues } };
const tokensOnlyRules = {
  'invoicely/no-arbitrary-tailwind-values': 'error',
  'no-restricted-syntax': [
    'error',
    {
      selector: "JSXAttribute[name.name='style']",
      message:
        'No inline style outside the components of apps/web/src/shared/ui: use Tailwind classes with the tokens of the theme (apps/web/src/shared/ui/theme.css), or a component of shared/ui (INV-100).',
    },
  ],
};

export default tseslint.config(
  // `.e2e-*`: the temporary api builds of the e2e tests (inside apps/api, at the depth of dist).
  // `generated/`: the Orval client of `pnpm contract:build`, never edited or formatted by hand (INV-106).
  // `e2e-results`, `test-results`: the files of the Playwright runs (INV-94).
  // `storybook-static`: the built Storybook of apps/web (INV-212).
  {
    ignores: [
      '**/dist/**',
      '**/.e2e-*/**',
      '**/node_modules/**',
      'fixtures/**',
      '.claude/**',
      'apps/web/src/shared/api/generated/**',
      'e2e-results/**',
      'test-results/**',
      '**/storybook-static/**',
    ],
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
  // ADR-001 "2. Слоеве": Supabase only in apps/web/src/shared/auth, for the login. INV-100: @radix-ui/* only in
  // apps/web/src/shared/ui.
  {
    files: ['apps/web/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    ignores: ['apps/web/src/shared/auth/**', 'apps/web/src/shared/ui/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [drizzleOnlyInData, supabaseOnlyInAuth, radixOnlyInSharedUi] }],
    },
  },
  {
    files: ['apps/web/src/shared/ui/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [drizzleOnlyInData, supabaseOnlyInAuth] }] },
  },
  // INV-100 "Вид и компоненти": outside apps/web/src/shared/ui no arbitrary Tailwind values and no inline style.
  {
    files: ['apps/web/src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    ignores: ['apps/web/src/shared/ui/**'],
    plugins: { invoicely: invoicelyPlugin },
    rules: tokensOnlyRules,
  },
  // INV-212: a story is laid out like a screen, so the stories next to the components of shared/ui (and the
  // configuration of Storybook) keep the same rules; only the components themselves are exempt.
  {
    files: ['apps/web/src/**/*.stories.tsx', 'apps/web/.storybook/**/*.{ts,tsx}'],
    plugins: { invoicely: invoicelyPlugin },
    rules: tokensOnlyRules,
  },
  {
    files: ['apps/api/src/**/*.repository.ts', 'apps/api/src/**/*.queries.ts', 'apps/api/src/common/db/**'],
    rules: { 'no-restricted-imports': 'off' },
  },
);
