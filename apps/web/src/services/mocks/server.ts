import { setupServer } from 'msw/node';
import { handlers } from './handlers';

// The MSW server for the Vitest tests of the screens (ADR-001 §13, §18): every resource answers from its mocks. A test
// starts it with mockServer.listen() and stops it with mockServer.close().
export const mockServer = setupServer(...handlers);
