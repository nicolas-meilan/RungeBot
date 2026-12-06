export const TEST_ENV = {
  CLIENT_ID: 'test-client-id',
  CLIENT_SECRET: 'test-client-secret',
  ENCRYPTION_KEY: 'test-encryption-key-of-32-characters',
  LOGIN_REDIRECT_URI: 'http://localhost/callback',
  ENVIRONMENT: 'test',
  LOGIN_PORT: '3339',
  PORT: '7788',
  SERVER_MODE: '',
  BOT_EVENTS_PASSWORD: 'overlay-secret',
  BOT_EVENTS_URL: 'ws://localhost:1234',
  AI_TIMEOUT_MS: '1000',
  AI_LOG_TOKEN_USAGE: 'false',
} as const;

Object.assign(process.env, TEST_ENV);
