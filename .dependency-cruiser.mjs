// Import boundaries, run by `pnpm lint` (lint:deps).
// The modules of apps/api follow the map of ADR-0004. This table is the only place that lists the modules, their level
// and the same-level modules each may also use; ADR-0004 does not repeat it.

const MODULES_DIR = '^apps/api/src/modules';
// The tests and the stories of apps/web stand next to their files and may reach what the file itself may not (a test
// of a component answers its requests with the mocks of services).
const WEB_TESTS = '\\.(test|stories)\\.tsx?$';

// level: L0..L3. alsoUses: the modules of the same level it may also use. Modules without code yet are listed too, so
// the boundaries hold from their first file.
const MODULES = {
  // L0
  workspaces: { level: 0, alsoUses: [] },
  audit: { level: 0, alsoUses: [] },
  files: { level: 0, alsoUses: [] },
  fx: { level: 0, alsoUses: [] },
  'chart-of-accounts': { level: 0, alsoUses: [] },
  periods: { level: 0, alsoUses: [] },
  companies: { level: 0, alsoUses: [] },
  // L1
  counterparties: { level: 1, alsoUses: [] },
  documents: { level: 1, alsoUses: ['counterparties'] },
  invoicing: { level: 1, alsoUses: ['counterparties', 'documents'] },
  // L2
  journal: { level: 2, alsoUses: [] },
  bank: { level: 2, alsoUses: ['journal'] },
  vat: { level: 2, alsoUses: ['bank'] },
  payroll: { level: 2, alsoUses: ['journal'] },
  // L3
  tasks: { level: 3, alsoUses: [] },
  checks: { level: 3, alsoUses: [] },
  reports: { level: 3, alsoUses: [] },
  onboarding: { level: 3, alsoUses: [] },
  dashboard: { level: 3, alsoUses: [] },
};

// Every other module uses workspaces (the access check) and audit; workspaces uses only audit; audit uses nothing.
function allowedFor(name) {
  if (name === 'audit') return [];
  if (name === 'workspaces') return ['audit'];
  const { level, alsoUses } = MODULES[name];
  const lower = Object.keys(MODULES).filter((m) => MODULES[m].level < level);
  return [...new Set(['workspaces', 'audit', ...lower, ...alsoUses])];
}

const moduleLevelRules = Object.keys(MODULES).map((name) => {
  const allowed = [name, ...allowedFor(name)];
  return {
    name: `module-uses-${name}`,
    comment: `${name} (L${MODULES[name].level}) may use only: ${allowedFor(name).join(', ') || 'nothing'}. A module uses lower levels and only the listed modules of its own level.`,
    severity: 'error',
    from: { path: `${MODULES_DIR}/${name}/` },
    to: { path: `${MODULES_DIR}/`, pathNot: `${MODULES_DIR}/(${allowed.join('|')})/` },
  };
});

// A folder under modules/ that is not in MODULES: its files, with imports or without.
const UNKNOWN_MODULE = `${MODULES_DIR}/(?!(${Object.keys(MODULES).join('|')})/)[^/]+/`;
const unknownModuleComment = 'Every folder under apps/api/src/modules is a module of MODULES in .dependency-cruiser.mjs (ADR-0004).';

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: 'no-circular',
      comment: 'No cycles between packages, modules or files: a cycle makes two parts change together.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'module-through-index',
      comment: 'A module imports another module only through its index.ts, so its insides can change without breaking others.',
      severity: 'error',
      from: { path: `${MODULES_DIR}/([^/]+)/` },
      to: { path: `${MODULES_DIR}/[^/]+/`, pathNot: [`${MODULES_DIR}/$1/`, `${MODULES_DIR}/[^/]+/index\\.ts$`] },
    },
    ...moduleLevelRules,
    { name: 'module-is-listed', comment: unknownModuleComment, severity: 'error', from: { path: UNKNOWN_MODULE }, to: {} },
    {
      name: 'module-is-listed-orphan',
      comment: unknownModuleComment,
      severity: 'error',
      from: { path: UNKNOWN_MODULE, orphan: true },
      to: {},
    },
    {
      name: 'common-not-to-modules',
      comment: 'Infrastructure (common/) does not import modules: every module may use it, so it cannot depend on one.',
      severity: 'error',
      from: { path: '^apps/api/src/common/' },
      to: { path: `${MODULES_DIR}/` },
    },
    {
      name: 'shared-imports-none-of-ours',
      comment: 'packages/shared is the API contract and imports nothing of ours.',
      severity: 'error',
      from: { path: '^packages/shared/' },
      to: { path: '^(packages/(domain|db)|apps)/' },
    },
    {
      name: 'domain-imports-only-shared',
      comment: 'packages/domain imports only packages/shared.',
      severity: 'error',
      from: { path: '^packages/domain/' },
      to: { path: '^(packages/db|apps)/' },
    },
    {
      name: 'db-imports-only-shared',
      comment: 'packages/db imports only packages/shared.',
      severity: 'error',
      from: { path: '^packages/db/' },
      to: { path: '^(packages/domain|apps)/' },
    },
    {
      name: 'web-imports-only-shared',
      comment: 'apps/web imports only packages/shared: money and rules stay in the api.',
      severity: 'error',
      from: { path: '^apps/web/' },
      to: { path: '^(packages/(domain|db)|apps/api)/' },
    },
    // The direction in apps/web/src is one: screens use fragments; fragments use services, components, helpers and
    // i18n; services use helpers; components and helpers use nothing above them.
    {
      name: 'web-fragments-not-screens',
      comment: 'A fragment does not import a screen or the router of the app.',
      severity: 'error',
      from: { path: '^apps/web/src/fragments/', pathNot: WEB_TESTS },
      to: { path: '^apps/web/src/(screens|app)/' },
    },
    {
      name: 'web-services-nothing-above',
      comment: 'services use only helpers.',
      severity: 'error',
      from: { path: '^apps/web/src/services/', pathNot: WEB_TESTS },
      to: { path: '^apps/web/src/(screens|app|fragments|components)/' },
    },
    {
      name: 'web-components-nothing-above',
      comment: 'components import no fragment, service or screen.',
      severity: 'error',
      from: { path: '^apps/web/src/components/', pathNot: WEB_TESTS },
      to: { path: '^apps/web/src/(screens|app|fragments|services)/' },
    },
    {
      name: 'web-helpers-nothing-above',
      comment: 'helpers import no fragment, service or screen.',
      severity: 'error',
      from: { path: '^apps/web/src/helpers/', pathNot: WEB_TESTS },
      to: { path: '^apps/web/src/(screens|app|fragments|services)/' },
    },
    {
      name: 'packages-not-to-apps',
      comment: 'Packages never import an app.',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(node_modules|dist)/' },
    tsPreCompilationDeps: true,
    // The workspace packages expose their sources through "exports" (for example "./src/index.ts").
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
};
