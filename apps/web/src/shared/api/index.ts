// shared/api: the only way to the api (ADR-001 §2, §4, §11). The generated client (generated/, from
// `pnpm contract:build`) calls apiFetch; ApiError is its error; useIntent keeps the Idempotency-Key of an intent; the
// query client is the cache of the app; useKeepApiAwake asks GET /health while the user is in the platform (INV-221). The MSW mocks are in mocks/ and are not exported here, so the build has none.
export { ApiError, apiFetch } from './api-fetch';
export { createQueryClient } from './query-client';
export { JOB_DONE_STATUSES, jobPollInterval } from './job-polling';
export { useIntent } from './use-intent';
export { useKeepApiAwake } from './keep-api-awake';
export type { Intent } from './use-intent';
