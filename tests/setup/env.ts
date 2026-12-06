export const TEST_ENV = {
  CLIENT_ID: 'test-client-id',
  CLIENT_SECRET: 'test-client-secret',
  ENCRYPTION_KEY: 'test-encryption-key-of-32-characters',
  // Blank: the server's own callback on PORT.
  LOGIN_REDIRECT_URI: '',
  ENVIRONMENT: 'test',
  PORT: '7788',
  SERVER_MODE: '',
  BOT_EVENTS_PASSWORD: 'overlay-secret',
  BOT_EVENTS_URL: 'ws://localhost:1234',
  AI_TIMEOUT_MS: '1000',
  AI_LOG_TOKEN_USAGE: 'false',
} as const;

Object.assign(process.env, TEST_ENV);
