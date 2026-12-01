import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { msw } from 'msw/vite';

export default defineConfig(({ mode }) => ({
  // `pnpm dev:mock` runs Vite in the mode "mock": only then the MSW plugin serves /mockServiceWorker.js (INV-106 К11).
  plugins: [react(), tailwindcss(), ...(mode === 'mock' ? [msw({ mode: 'worker-only' })] : [])],
  // "@/..." is apps/web/src: the alias that components.json gives the shadcn CLI (`shadcn add`).
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
}));
