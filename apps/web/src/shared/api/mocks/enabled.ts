// The resources that answer from MSW in `pnpm dev:mock` (names of handlersByResource in handlers.ts). The task
// "Свързване" of a resource removes it from here; then `pnpm dev:mock` sends its requests to the real api.
export const enabledResources: readonly string[] = [];
