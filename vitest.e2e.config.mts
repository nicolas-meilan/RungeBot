import { defineConfig } from 'vitest/config';
import base from './vitest.config.mts';

// The tests in a real browser (`yarn test:e2e`), apart from `yarn test`: they need Chrome and the built pages.
export default defineConfig({
  ...base,
  test: { ...base.test, projects: undefined, include: ['tests/e2e/**/*.test.ts'], testTimeout: 90_000, hookTimeout: 30_000 },
});
