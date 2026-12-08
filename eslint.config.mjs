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
  message: 'Supabase is allowed only in apps/web/src/helpers/auth, for the login (ADR-001 Frontend архитектура, 2.).',
};

// INV-100 "Вид и компоненти", ADR-001 "2. Папки", правило 2: Radix only inside apps/web/src/components. The frame of a
// modal is components/modal and of a section components/section; a fragment never draws its own.
const radixOnlyInComponents = {
  group: ['@radix-ui/*', 'radix-ui'],
  message:
    'Radix only inside apps/web/src/components: draw a modal with components/modal and take the other parts from components (INV-100, ADR-001 2., правило 2).',
};

// ADR-001 "2. Папки", правило 5 and "4. Данни от API и състояние": no global store.
const noGlobalStore = {
  group: ['redux', 'redux/*', 'react-redux', '@reduxjs/*', 'zustand', 'zustand/*', 'jotai', 'jotai/*', 'mobx', 'mobx/*', 'mobx-react', 'mobx-react-lite'],
  message:
    'No global store (redux, zustand, jotai, mobx): the state is in the cache of the requests, the address and the component (ADR-001 4.).',
};

// INV-100 "Вид и компоненти": no arbitrary values in Tailwind classes outside apps/web/src/components (w-[13px],
// bg-[#f97316], w-(--x), [mask-type:alpha]). The sizes come from the Tailwind scale and everything else from the tokens
// of the theme (apps/web/src/components/theme.css); a new size or colour is a new token there.
const CLASS_HELPERS = new Set(['cn', 'clsx', 'cva', 'twMerge']);
const isArbitrary = (cls) => cls.includes('[') || /[\w-]-\(/.test(cls);
const noArbitraryTailwindValues = {
  meta: {
    type: 'problem',
    docs: { description: 'Tailwind classes use the scale and the theme tokens, never an arbitrary value.' },
    schema: [],
    messages: {
      arbitrary:
        'Arbitrary value in the Tailwind class "{{cls}}": use a token of the theme (apps/web/src/components/theme.css) or the Tailwind scale instead, e.g. w-4, mt-2, bg-primary, text-muted-foreground, rounded-lg. A new size or colour is added as a token in the theme.',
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

const CYRILLIC = /[\u0400-\u04FF]/;
const TEXT_ATTRIBUTES = new Set(['aria-label', 'title', 'placeholder', 'alt']);

// ADR-001 "14. Текстове и език": no Bulgarian text in JSX or in aria-label, title, placeholder and alt; the screen
// writes t('bankAccounts.add') and the text is a key of apps/web/src/i18n/bg.json.
const noBulgarianText = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      text: 'Bulgarian text in the code: put it in apps/web/src/i18n/bg.json and write t(\'<key>\') (ADR-001 14.).',
    },
  },
  create(context) {
    const cyrillicIn = (node) =>
      (node.type === 'Literal' && typeof node.value === 'string' && CYRILLIC.test(node.value)) ||
      (node.type === 'TemplateLiteral' && node.quasis.some((q) => CYRILLIC.test(q.value.raw)));
    return {
      JSXText(node) {
        if (CYRILLIC.test(node.value)) context.report({ node, messageId: 'text' });
      },
      JSXExpressionContainer(node) {
        if (node.parent.type !== 'JSXAttribute' && cyrillicIn(node.expression)) context.report({ node, messageId: 'text' });
      },
      JSXAttribute(node) {
        if (node.value === null || node.name.type !== 'JSXIdentifier' || !TEXT_ATTRIBUTES.has(node.name.name)) return;
        const value = node.value.type === 'JSXExpressionContainer' ? node.value.expression : node.value;
        if (cyrillicIn(value)) context.report({ node, messageId: 'text' });
      },
    };
  },
};

// ADR-001 "2. Папки", правило 6: no index.ts that exports a folder; an import names the file.
const noFolderIndex = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      index:
        'No index.ts that exports a folder: it brings the whole folder into every screen that uses one thing of it. Import from the file itself (ADR-001 2., правило 6).',
    },
  },
  create(context) {
    if (!/(^|[\\/])index\.tsx?$/.test(context.filename)) return {};
    const report = (node) => {
      if (node.source !== null && node.source !== undefined) context.report({ node, messageId: 'index' });
    };
    return { ExportAllDeclaration: report, ExportNamedDeclaration: report };
  },
};

// One plugin object for every block that uses it (ESLint refuses two different objects under one name).
const invoicelyPlugin = {
  rules: {
    'no-arbitrary-tailwind-values': noArbitraryTailwindValues,
    'no-bulgarian-text': noBulgarianText,
    'no-folder-index': noFolderIndex,
  },
};
const tokensOnlyRules = {
  'invoicely/no-arbitrary-tailwind-values': 'error',
  'no-restricted-syntax': [
    'error',
    {
      selector: "JSXAttribute[name.name='style']",
      message:
        'No inline style outside the base parts of the theme (themeParts in eslint.config.mjs): use Tailwind classes with the tokens of the theme (apps/web/src/components/theme.css), or a component of components (INV-100).',
    },
  ],
};

// The base parts of the theme in apps/web/src/components: the only files that may hold an arbitrary Tailwind value or
// an inline style (INV-100). A new one is added here by the task that brings it.
const themeParts = [
  'ai-box',
  'ai-line',
  'alert',
  'avatar',
  'badge',
  'button',
  'card',
  'checkbox',
  'modal',
  'dropdown-menu',
  'filter-chip',
  'firm-dot',
  'firm-pill',
  'icon-button',
  'input',
  'key-value-list',
  'kpi-tile',
  'label',
  'list-row',
  'logo',
  'nav-pills',
  'page-header',
  'popover',
  'search-field',
  'section-label',
  'segmented',
  'select',
  'sheet',
  'skeleton',
  'sonner',
  'table',
  'virtual-table-body',
];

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
      'apps/web/src/services/generated/**',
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
  // ADR-001 "2. Папки": Supabase only in apps/web/src/helpers/auth, for the login; @radix-ui/* only in
  // apps/web/src/components; no global store anywhere.
  {
    files: ['apps/web/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    ignores: ['apps/web/src/helpers/auth/**', 'apps/web/src/components/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [drizzleOnlyInData, supabaseOnlyInAuth, radixOnlyInComponents, noGlobalStore] }],
    },
  },
  {
    files: ['apps/web/src/helpers/auth/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [drizzleOnlyInData, radixOnlyInComponents, noGlobalStore] }] },
  },
  {
    files: ['apps/web/src/components/**/*.{ts,tsx,mts,cts,js,mjs,cjs}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [drizzleOnlyInData, supabaseOnlyInAuth, noGlobalStore] }] },
  },
  // ADR-001 "2. Папки", правило 9: the network only through apps/web/src/services (the login of Supabase asks its own
  // server from helpers/auth).
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/services/**', 'apps/web/src/helpers/auth/**', 'apps/web/src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'The network goes only through apps/web/src/services (ADR-001 2., правило 9).' },
        { name: 'XMLHttpRequest', message: 'The network goes only through apps/web/src/services (ADR-001 2., правило 9).' },
      ],
    },
  },
  // ADR-001 "2. Папки", правило 6, and "14. Текстове и език". The tests, the stories and the made-up answers of the
  // mocks show sample texts of their own.
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    plugins: { invoicely: invoicelyPlugin },
    rules: { 'invoicely/no-folder-index': 'error' },
  },
  {
    files: ['apps/web/src/**/*.tsx'],
    ignores: ['apps/web/src/**/*.test.tsx', 'apps/web/src/**/*.stories.tsx', 'apps/web/src/services/mocks/**'],
    plugins: { invoicely: invoicelyPlugin },
    rules: { 'invoicely/no-bulgarian-text': 'error' },
  },
  // INV-100 "Вид и компоненти": no arbitrary Tailwind values and no inline style, except in the base parts of the
  // theme (the shadcn/ui components and the parts drawn next to them, the former shared/ui). The other shared parts of
  // components (DataTable, Section, the forms) keep the rule, as before INV-220.
  {
    files: ['apps/web/src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    ignores: themeParts.map((name) => `apps/web/src/components/${name}.tsx`),
    plugins: { invoicely: invoicelyPlugin },
    rules: tokensOnlyRules,
  },
  // INV-212: a story is laid out like a screen, so the stories next to the components of components (and the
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
