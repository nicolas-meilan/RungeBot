import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { network } from './helpers';

beforeAll(() => network.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  // Vitest runs without globals, so Testing Library cannot unmount on its own.
  cleanup();
  network.resetHandlers();
});
afterAll(() => network.close());
