import { vi } from 'vitest';
import { getTestDatabase, openTestDatabase } from '../setup/testDatabase';

export const bootApp = async () => {
  vi.resetModules();
  await openTestDatabase();
  const { initializeDatabase } = await import('../../src/db/schema');
  await initializeDatabase();
  const chatCommands = await import('../../src/db/chatCommands');
  await chatCommands.initializeChatCommandRuntime();
  return { chatCommands };
};

export const bootSchemaOnly = async () => {
  vi.resetModules();
  await openTestDatabase();
  const { initializeDatabase } = await import('../../src/db/schema');
  await initializeDatabase();
};

export const query = <T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> => (
  new Promise((resolve, reject) => {
    getTestDatabase().all<T>(sql, params, (error, rows) => (error ? reject(error) : resolve(rows)));
  })
);

export const execute = (sql: string, params: unknown[] = []): Promise<void> => new Promise((resolve, reject) => {
  getTestDatabase().run(sql, params, (error) => (error ? reject(error) : resolve()));
});

export const OWNER_ID = '1001';
