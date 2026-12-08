import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { msw } from 'msw/vite';

// INV-98: the build writes version.json with the commit it was built from, served as /version.json, so a smoke run
// after a deploy knows the new web is there. Render sets RENDER_GIT_COMMIT itself; without it the commit is "unknown".
function versionJson(): Plugin {
  return {
    name: 'invoicely-version-json',
    apply: 'build',
    generateBundle() {
      const commit = process.env['RENDER_GIT_COMMIT']?.trim() || 'unknown';
      this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ commit })}\n` });
    },
  };
}

export default defineConfig(({ mode }) => ({
  // `pnpm dev:mock` runs Vite in the mode "mock": only then the MSW plugin serves /mockServiceWorker.js (INV-106 К11).
  plugins: [react(), tailwindcss(), versionJson(), ...(mode === 'mock' ? [msw({ mode: 'worker-only' })] : [])],
  // "@/..." is apps/web/src: the alias that components.json gives the shadcn CLI (`shadcn add`).
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // packages/shared is one entry (index.ts) that re-exports the whole contract, and its files only define constants and
  // schemas: nothing happens on import. Said here, the build keeps of it only what a screen uses; without it one schema
  // imported by a screen brings every contract file into that screen's file and more of zod into the initial load
  // (ADR-001 §15: 220 KB for a first opening).
  build: {
    rollupOptions: { treeshake: { moduleSideEffects: (id) => !id.includes('/packages/shared/src/') } },
  },
}));
