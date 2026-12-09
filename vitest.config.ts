// The tests of the money (Yoan, 09.12.2026: the project tests only the sums, VAT, the numbers and the data of an
// invoice), run once from the root by `pnpm test` (vitest run, no watch).
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: false,
  },
});
