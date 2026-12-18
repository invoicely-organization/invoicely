import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/app';
import { apiBaseUrl } from './config';

async function start(): Promise<void> {
  const container = document.getElementById('root');
  if (container === null) {
    throw new Error('index.html has no #root element');
  }
  // Shows in the page which api this build talks to, so a deploy can be checked without devtools.
  container.dataset['apiUrl'] = apiBaseUrl;

  // `pnpm dev:mock` (Vite in the mode "mock"): the resources of services/mocks/enabled.ts answer from MSW. In every
  // other mode the condition is false at build time and the bundle has no MSW.
  if (import.meta.env.MODE === 'mock') {
    const { startMocks } = await import('./services/mocks/browser');
    await startMocks();
  }

  // PROTOTYPE, throwaway (`pnpm prototype:kontirane`): every resource answers from MSW, so the real frame runs without the api.
  if (import.meta.env.MODE === 'prototype') {
    const { startMocks } = await import('./services/mocks/browser');
    await startMocks(true);
  }

  createRoot(container).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
