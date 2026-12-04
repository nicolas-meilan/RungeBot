import { beforeEach, vi } from 'vitest';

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

// Kept across vi.resetModules(), like the db: the broadcaster a test sets stays set after a module reset.
// A plain object, so a test can spy on getBroadcasterUsername (for example, to simulate a missing broadcaster).
vi.mock('../../src/config/activeChannel', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/config/activeChannel')>(),
}));

beforeEach(async () => {
  const { setTestBroadcaster } = await import('./activeChannel');
  setTestBroadcaster();
});
