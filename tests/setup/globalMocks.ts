import { vi } from 'vitest';

vi.mock('../../src/db/index', async () => {
  const { testDatabaseProxy } = await import('./testDatabase');
  return { default: testDatabaseProxy, DATABASE: ':memory:' };
});

vi.mock('../../src/utils/logger', () => ({
  default: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('dotenv', () => {
  const config = vi.fn(() => ({ parsed: {} }));
  return { default: { config }, config };
});
