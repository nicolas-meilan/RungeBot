import { vi } from 'vitest';

// Entry points open the database with openDatabase(); in tests they get the in-memory test database.
vi.mock('@runge-bot/db', async () => {
  const { getTestDatabase } = await import('./testDatabase');
  return { openDatabase: async () => getTestDatabase() };
});

vi.mock('@runge-bot/core/utils/logger', () => ({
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
