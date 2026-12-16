import { setupWorker } from 'msw/browser';
import { enabledResources } from './enabled';
import { handlersByResource } from './handlers';

// The MSW worker of `pnpm dev:mock`: only the resources of enabled.ts answer from the mocks; every other request goes to
// the api. main.tsx loads this file only in the mode "mock", so the production build has no MSW.
export async function startMocks(all = false): Promise<void> {
  // PROTOTYPE: `all` answers every resource from the mocks.
  const handlers = (all ? Object.keys(handlersByResource) : enabledResources).flatMap((resource) => handlersByResource[resource] ?? []);
  await setupWorker(...handlers).start({
    serviceWorker: { url: '/mockServiceWorker.js' },
    onUnhandledFrame: 'bypass',
  });
}
