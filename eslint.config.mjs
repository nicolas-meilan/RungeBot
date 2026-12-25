import globals from "globals";
import pluginJs from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";

const webFiles = ["apps/web/src/**/*.{ts,tsx}", "tests/web/**/*.{ts,tsx}"];


/** @type {import('eslint').Linter.Config[]} */
export default [
  {
    ignores: ["**/dist/**", "coverage/**", "apps/desktop/build/**", "**/.astro/**"],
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
    // The core reaches storage, Twitch, and the network only through the ports in its domain/ folder:
    // it imports neither the other workspaces (they implement the ports or wire them up) nor I/O libraries.
    files: ["libs/core/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [
          "axios", "ws", "http", "https", "net", "fs", "child_process", "better-sqlite3", "kysely", "tmi.js",
          "dotenv", "zod",
        ].map((name) => ({ name, message: "The core does no I/O: use a port from libs/core/src/domain." })),
        patterns: [{
          group: ["@runge-bot/*", "**/src/**", "**/libs/**", "**/apps/**"],
          message: "The core depends on no other workspace: the adapters depend on it.",
        }],
      }],
    },
  },
  {
    // The deploy configuration knows nothing about the bot.
    files: ["libs/config/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["@runge-bot/*", "**/src/**", "**/libs/**", "**/apps/**"], message: "libs/config depends on no other workspace." }],
      }],
    },
  },
  {
    // The contracts of the API are shared with the front and the overlay: only Zod, no other workspace.
    files: ["libs/contracts/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["@runge-bot/*", "**/src/**", "**/libs/**", "**/apps/**"], message: "libs/contracts depends on no other workspace." }],
      }],
    },
  },
  {
    // Libraries never import the apps that wire them up.
    files: ["libs/**/*.ts"],
    ignores: ["libs/core/**", "libs/config/**", "libs/contracts/**"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["@runge-bot/server", "@runge-bot/server/*", "@runge-bot/cli", "@runge-bot/cli/*", "**/src/**", "**/libs/**", "**/apps/**"], message: "Libraries never import apps." }],
      }],
    },
  },
  {
    // The panel (apps/web) and its tests run in the browser, with React.
    ...jsxA11y.flatConfigs.recommended,
    ...reactHooks.configs.flat.recommended,
    plugins: { ...jsxA11y.flatConfigs.recommended.plugins, ...reactHooks.configs.flat.recommended.plugins },
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      ...reactHooks.configs.flat.recommended.rules,
      // JSX keeps its own layout: the base rule does not understand it.
      "indent": ["error", 2, { ignoredNodes: ["JSXElement", "JSXElement *", "JSXFragment", "JSXFragment *"] }],
      "semi": ["error", "always"],
    },
    files: webFiles,
    languageOptions: { ...jsxA11y.flatConfigs.recommended.languageOptions, globals: globals.browser },
  },
  {
    // OBS overlay is a standalone app and runs as plain browser TypeScript.
    files: ["apps/overlay/src/**/*.ts"],
    languageOptions: { globals: globals.browser },
    rules: {
      // The overlay page stays small: of our workspaces it only uses the Zod-free modules of the contracts.
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@runge-bot/*", "!@runge-bot/contracts", "@runge-bot/contracts/*", "!@runge-bot/contracts/overlayText", "!@runge-bot/contracts/battle", "**/libs/**", "**/apps/**"],
          message: "The overlay page imports only @runge-bot/contracts/overlayText and battle of our workspaces.",
        }],
      }],
    },
  },
  {
    // The battles of the giveaways, which open inside the overlay: plain browser modules, without our workspaces.
    files: ["apps/giveaways/**/*.js"],
    languageOptions: { globals: globals.browser },
    rules: {
      // Drawing code, laid out by Prettier: it breaks long expressions its own way.
      "indent": "off",
      "no-restricted-imports": ["error", { patterns: [{ group: ["@runge-bot/*", "**/libs/**", "**/apps/**"], message: "The battles import nothing of our workspaces." }] }],
    },
  },
  {
    // The desktop app starts the bundled server as a child process and talks with it through messages: of our
    // workspaces it imports only the contracts, never the server's code.
    files: ["apps/desktop/src/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@runge-bot/*", "!@runge-bot/contracts", "**/libs/**", "**/apps/**"],
          message: "The desktop app imports only @runge-bot/contracts of our workspaces.",
        }],
      }],
    },
  },
  {
    // The preload script and the loading screen run in the window.
    files: ["apps/desktop/src/preload.ts", "apps/desktop/static/**/*.js"],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
  },
  {
    // The front reaches the server only over HTTP: of our workspaces it imports only the contracts.
    files: ["apps/web/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["@runge-bot/*", "!@runge-bot/contracts", "**/libs/**", "**/apps/**", "**/tests/**"],
          message: "The panel imports only @runge-bot/contracts of our workspaces.",
        }],
      }],
    },
  },
  {
    // The landing is a static site: of our code it reads only the panel's theme and About data (through the
    // @panel/about alias), never the panel's components or the other workspaces.
    files: ["apps/landing/**/*.{ts,mjs}"],
    languageOptions: { globals: globals.browser },
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: ["@runge-bot/*", "**/libs/**", "**/apps/**", "**/web/**"], message: "The landing imports only @panel/about of our code." }],
      }],
    },
  },
];
