import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const fromRoot = (folder: string) => fileURLToPath(new URL(folder, import.meta.url));

// Tests run the libraries from their sources, not from dist (tsconfig.test.json maps the same paths).
const workspaceAliases = [
  { find: /^@runge-bot\/db$/, replacement: fromRoot('./libs/db/src/index.ts') },
  { find: /^@runge-bot\/(core|config|contracts|db|twitch)\/(.*)$/, replacement: `${fromRoot('./libs/')}$1/src/$2` },
];

export default defineConfig({
  resolve: { alias: workspaceAliases },
  test: {
    environment: 'node',
    pool: 'forks',
    setupFiles: ['tests/setup/env.ts', 'tests/setup/globalMocks.ts', 'tests/setup/waiting.ts'],
    restoreMocks: true,
    unstubEnvs: true,
    testTimeout: 15_000,
    coverage: {
      provider: 'v8',
      include: ['libs/*/src/**/*.ts', 'apps/*/src/**/*.ts', 'apps/web/src/**/*.tsx'],
      reporter: ['text-summary', 'html'],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
        },
      },
      {
        // The panel (apps/web): a browser-like DOM, without the server's setup (database, logger).
        plugins: [react()],
        resolve: { alias: workspaceAliases },
        test: {
          name: 'web',
          include: ['tests/web/**/*.test.{ts,tsx}'],
          environment: 'happy-dom',
          // The panel's iframes (overlay, alerts, battles) get their address and nothing is fetched: by default happy-dom
          // reports an error for each.
          environmentOptions: { happyDOM: { settings: { enableIframePageLoading: true, navigation: { disableChildFrameNavigation: true } } } },
          setupFiles: ['tests/web/setup.ts', 'tests/setup/waiting.ts'],
          restoreMocks: true,
          unstubGlobals: true,
        },
      },
    ],
  },
});
