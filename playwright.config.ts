// INV-94: the Playwright E2E scenarios. Run them through `pnpm e2e` (the local stack, tools/e2e/run.mjs) or
// `pnpm e2e:staging` (the @smoke scenarios against staging, tools/e2e/staging.mjs), which give the addresses in E2E_*.
// - local: e2e/scenarios/ and the framework checks of e2e/framework/; the tests tagged @clock move the time of the whole
//   stack, so they run alone, after the others, with one worker.
// - E2E_SCENARIOS_DIR=<dir>: only the specs of <dir> (e2e/framework.test.mjs runs the broken scenarios of e2e/broken/).
// - staging: only the @smoke scenarios of e2e/scenarios/, without trace and screenshots, which would keep what was typed
//   into the fields (К15).
// Chromium only; no retries: a flaky test is a bug.
import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';
import process from 'node:process';

const staging = process.env.E2E_TARGET === 'staging';
const only = process.env.E2E_SCENARIOS_DIR?.trim();
const resultsDir = process.env.E2E_RESULTS_DIR ?? join('e2e-results', 'last');

const local = [
  { name: 'scenarios', testDir: 'e2e', testMatch: ['scenarios/**/*.spec.ts', 'framework/**/*.spec.ts'], grepInvert: /@clock/ },
  // К10: the clock is one for the whole stack.
  { name: 'clock', testDir: 'e2e', testMatch: ['scenarios/**/*.spec.ts', 'framework/**/*.spec.ts'], grep: /@clock/, dependencies: ['scenarios'], workers: 1 },
];

export default defineConfig({
  outputDir: join(resultsDir, 'playwright'),
  forbidOnly: true,
  retries: 0,
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['./tools/e2e/reporter.ts']],
  use: {
    ...devices['Desktop Chrome'],
    locale: 'bg-BG',
    timezoneId: 'Europe/Sofia',
    trace: staging ? 'off' : 'retain-on-failure',
    screenshot: staging ? 'off' : 'only-on-failure',
  },
  projects: only
    ? [{ name: 'scenarios', testDir: only }]
    : staging
      ? [{ name: 'smoke', testDir: join('e2e', 'scenarios'), grep: /@smoke/ }]
      : local,
});
