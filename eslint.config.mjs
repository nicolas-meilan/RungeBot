import globals from "globals";
import pluginJs from "@eslint/js";
import tseslint from "typescript-eslint";


/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    ignores: ["dist/**", "coverage/**"],
  },
  pluginJs.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    files: ["**/*.{js,mjs,cjs,ts}"],
    rules: {
      'no-undef': ['error', { 'typeof': false }],
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      'no-process-env': 'off',
      'no-exports-assign': 'off',
      "indent": ["error", 2],
      "semi": ["error", "always"],
    }},
  {
    // The core reaches storage, Twitch, and the network only through the ports in src/domain.
    // The adapters below are not core: they implement the ports or wire them up.
    files: [
      "src/domain/**/*.ts",
      "src/actions/**/*.ts",
      "src/configuration/**/*.ts",
      "src/commandDispatcher.ts",
      "src/useCases/**/*.ts",
      "src/services/**/*.ts",
    ],
    ignores: [
      "src/services/twitch/**",
      "src/services/botEvents.ts",
      "src/services/obsViewsServer.ts",
      "src/services/channelContext.ts",
      "src/services/httpClient.ts",
      // Rewritten in B5, when the AI client becomes a port.
      "src/services/aiService/aiClient.ts",
    ],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [
          "axios", "ws", "http", "https", "net", "fs", "child_process", "better-sqlite3", "kysely", "tmi.js",
        ].map((name) => ({ name, message: "The core does no I/O: use a port from src/domain." })),
        patterns: [{
          group: [
            "**/db", "**/db/*", "**/twitch/*", "**/runtime/*", "**/scripts/*",
            "**/botEvents", "**/obsViewsServer", "**/channelContext", "**/httpClient",
          ],
          message: "The core depends only on src/domain ports, never on adapters.",
        }],
      }],
    },
  },
];