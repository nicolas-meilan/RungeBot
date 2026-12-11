export const TEST_ENV = {
  DISTRIBUTION: '',
  PRIVATE_CLIENT_ID: 'test-client-id',
  PRIVATE_CLIENT_SECRET: 'test-client-secret',
  PUBLIC_CLIENT_ID: 'test-public-client-id',
  ENCRYPTION_KEY: 'test-encryption-key-of-32-characters',
  // Blank: the server's own callback on PORT.
  LOGIN_REDIRECT_URI: '',
  PORT: '7788',
  SERVER_MODE: '',
  BOT_EVENTS_URL: 'ws://localhost:1234',
  AI_TIMEOUT_MS: '1000',
  AI_LOG_TOKEN_USAGE: 'false',
  // Blank: a developer's .env key never makes a test send anything.
  TELEMETRY: '',
  TELEMETRY_KEY: '',
  TELEMETRY_HOST: '',
} as const;

Object.assign(process.env, TEST_ENV);
