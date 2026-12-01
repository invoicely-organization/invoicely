import { setupWorker } from 'msw/browser';
import { enabledResources } from './enabled';
import { handlersByResource } from './handlers';

// The MSW worker of `pnpm dev:mock`: only the resources of enabled.ts answer from the mocks; every other request goes to
// the api. main.tsx loads this file only in the mode "mock", so the production build has no MSW.
export async function startMocks(): Promise<void> {
  const handlers = enabledResources.flatMap((resource) => handlersByResource[resource] ?? []);
  await setupWorker(...handlers).start({
    serviceWorker: { url: '/mockServiceWorker.js' },
    onUnhandledFrame: 'bypass',
  });
}
