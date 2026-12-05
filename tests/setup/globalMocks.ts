import { vi } from 'vitest';

// Entry points open the database with openDatabase(); in tests they get the in-memory test database.
vi.mock('../../src/db/index', async () => {
  const { getTestDatabase } = await import('./testDatabase');
  return { DATABASE: ':memory:', openDatabase: async () => getTestDatabase() };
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
