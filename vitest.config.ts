// Unit tests of the workspaces, run once from the root by `pnpm test` (vitest run, no watch).
// e2e/ is the repo-level suite and runs on node:test after this.
import ts from 'typescript';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

// NestJS resolves constructor parameters from the decorator metadata `tsc` emits (emitDecoratorMetadata in
// apps/api/tsconfig.json). The default transform of Vite (esbuild) does not emit it, so a test that builds the api's
// AppModule fails to inject a provider without an explicit @Inject. The api sources go through the TypeScript compiler
// instead, as in the production build.
function apiDecoratorMetadata(): Plugin {
  return {
    name: 'invoicely-api-decorator-metadata',
    enforce: 'pre',
    transform(code, id) {
      if (!/\/apps\/api\/src\/.+\.ts$/.test(id)) return null;
      const out = ts.transpileModule(code, {
        fileName: id,
        compilerOptions: {
          target: ts.ScriptTarget.ES2023,
          module: ts.ModuleKind.ESNext,
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          sourceMap: true,
        },
      });
      return { code: out.outputText, map: out.sourceMapText ?? null };
    },
  };
}

export default defineConfig({
  plugins: [apiDecoratorMetadata()],
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    passWithNoTests: false,
  },
});
