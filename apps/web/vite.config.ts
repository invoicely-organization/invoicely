import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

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

export default defineConfig({
  plugins: [react(), tailwindcss(), versionJson()],
  // "@/..." is apps/web/src: the alias that components.json gives the shadcn CLI (`shadcn add`).
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
});
