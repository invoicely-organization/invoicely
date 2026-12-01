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
  // The mode "mock" optimizes its dependencies into its own folder: its bundles (msw and msw/browser share a chunk) differ
  // from those of plain dev, and in one folder a plain dev started next to it re-optimizes over them, so the mock page
  // loads a chunk that is gone and MSW never starts (INV-197, К11 of INV-106 runs both at once).
  cacheDir: mode === 'mock' ? 'node_modules/.vite-mock' : 'node_modules/.vite',
  // "@/..." is apps/web/src: the alias that components.json gives the shadcn CLI (`shadcn add`).
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
}));
