// The data of a screen whose requests are not in the first load of the app (ADR-001 §15: the first load has a limit
// of size, kept by e2e/web-structure.test.mjs): the route's loader asks for the file of the service next to the file
// of the screen and, once it has come, for the data. A file that does not come is left for the screen, which asks
// again and shows the failure.
export function prefetchWith<TService>(load: () => Promise<TService>, prefetch: (service: TService) => void): void {
  void load().then(prefetch, () => undefined);
}
