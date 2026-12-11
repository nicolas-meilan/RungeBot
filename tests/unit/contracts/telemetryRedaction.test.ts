import { describe, expect, it } from 'vitest';
import { redactError, redactExceptionProperties, redactTelemetryPath, redactTelemetryText } from '@runge-bot/contracts/telemetryRedaction';

const TWITCH_TOKEN = 'abcd1234efgh5678ijkl9012mnop34';

describe('redactTelemetryText', () => {
  it('redacts credentials in headers, pairs, and chat passwords', () => {
    const text = [
      `Authorization: Bearer ${TWITCH_TOKEN}`,
      `oauth:${TWITCH_TOKEN}`,
      'TWITCH_USER_ACCESS_TOKEN=shorttoken',
      '{"access_token":"short","refresh_token": "other"}',
      'client_secret=s3cr3t&grant_type=refresh_token',
      'ENCRYPTION_KEY: not-a-real-key',
      'apiKey=xyz VALORANT_API_KEY=xyz',
    ].join('\n');
    const redacted = redactTelemetryText(text);
    for (const secret of [TWITCH_TOKEN, 'shorttoken', '"short"', '"other"', 's3cr3t', 'not-a-real-key', 'xyz']) {
      expect(redacted).not.toContain(secret);
    }
    expect(redacted).toContain('grant_type=refresh_token');
  });

  it('redacts key shapes, encrypted values, and long tokens', () => {
    const redacted = redactTelemetryText(
      `phx_Abc123Def456Ghi sk-proj-1234567890abcdef v1:aGVsbG8=:d29ybGQ=:Zm9vYmFy ${TWITCH_TOKEN} 0f8fad5b-d9cb-469f-a165-70867728950e`,
    );
    expect(redacted).toBe('[redacted] [redacted] [redacted] [redacted] [redacted]');
  });

  it('keeps error codes, numbers, and ordinary words', () => {
    expect(redactTelemetryText('ENOENT: no such file, code: SQLITE_BUSY, status 503 after 3 retries'))
      .toBe('ENOENT: no such file, code: SQLITE_BUSY, status 503 after 3 retries');
  });

  it('removes the system user from Windows, macOS, and Linux paths', () => {
    const stack = [
      'Error: boom',
      '    at run (C:\\Users\\sebas\\AppData\\Local\\Programs\\RungeBot\\resources\\app.asar\\build\\server.js:10:5)',
      '    at main (C:/Users/sebas/Documents/RungeBot/apps/server/dist/start.js:3:1)',
      '    at x (/home/streamer/rungebot/server.js:1:1)',
      '    at y (/Users/streamer/Library/Application Support/RungeBot/server.js:1:1)',
      'open file:///C:/Users/sebas/secret.txt',
    ].join('\n');
    const redacted = redactTelemetryText(stack);
    expect(redacted).not.toContain('sebas');
    expect(redacted).not.toContain('streamer');
    expect(redacted).toContain('C:\\Users\\[user]\\AppData\\Local\\Programs\\RungeBot\\resources\\app.asar\\build\\server.js:10:5');
    expect(redacted).toContain('/home/[user]/rungebot/server.js:1:1');
    expect(redacted).toContain('file://[path]');
  });

  it('keeps the path of known hosts without query, drops other URLs, and hides routes with tokens', () => {
    const redacted = redactTelemetryText([
      'at http://localhost:6789/assets/index-Bx3.js:1:200',
      'GET https://api.twitch.tv/helix/users?login=streamer failed',
      'https://www.twitch.tv/streamer',
      'POST https://my-private-endpoint.example.com/hook/abc?key=1 failed',
      'ws://localhost:6789/events/0123abcd',
      'http://127.0.0.1:6789/overlay/tok3n/config',
      'GET /overlay-assets/f00d',
    ].join('\n'));
    expect(redacted).toContain('http://localhost:6789/assets/index-Bx3.js:1:200');
    expect(redacted).toContain('https://api.twitch.tv/helix/users failed');
    expect(redacted).not.toContain('streamer');
    expect(redacted).not.toContain('my-private-endpoint');
    expect(redacted).toContain('ws://localhost:6789/events/[id]');
    expect(redacted).toContain('http://127.0.0.1:6789/overlay/[id]/config');
    expect(redacted).toContain('/overlay-assets/[id]');
    expect(redacted).not.toMatch(/tok3n|0123abcd|f00d/);
  });

  it('redacts emails, channels, mentions, and known values', () => {
    const redacted = redactTelemetryText(
      'mail someone@example.com about #streamer and @viewer_1; Streamer and botty failed, not bottyx',
      ['streamer', 'botty'],
    );
    expect(redacted).toBe('mail [email] about #[redacted] and @[user]; [redacted] and [redacted] failed, not bottyx');
  });
});

describe('redactError', () => {
  it('redacts the message and the stack of an Error and keeps its type', () => {
    const error = new TypeError(`Token ${TWITCH_TOKEN} of #streamer was rejected`);
    error.stack = `TypeError: ${error.message}\n    at C:\\Users\\sebas\\app.js:1:1`;
    const redacted = redactError(error);
    expect(redacted.type).toBe('TypeError');
    expect(redacted.message).toBe('Token [redacted] of #[channel] was rejected');
    expect(redacted.stack).not.toContain(TWITCH_TOKEN);
    expect(redacted.stack).not.toContain('sebas');
  });

  it('caps long messages and stacks', () => {
    const error = new Error('x '.repeat(2_000));
    error.stack = 'y '.repeat(10_000);
    const redacted = redactError(error);
    expect(redacted.message.length).toBe(1_000);
    expect(redacted.stack?.length).toBe(8_000);
  });

  it('keeps only the type of thrown values that are not errors or strings', () => {
    expect(redactError({ token: TWITCH_TOKEN })).toEqual({ type: 'object', message: '' });
    expect(redactError(`failed for #streamer`)).toEqual({ type: 'string', message: 'failed for #[channel]' });
  });
});

describe('redactTelemetryPath', () => {
  it('removes the system user from absolute and relative paths', () => {
    expect(redactTelemetryPath('C:\\Users\\sebas\\AppData\\Local\\RungeBot\\server.js')).toBe('C:\\Users\\[user]\\AppData\\Local\\RungeBot\\server.js');
    expect(redactTelemetryPath('../../Users/sebas/AppData/main.js')).toBe('../../Users/[user]/AppData/main.js');
    expect(redactTelemetryPath('/home/sebas/rungebot/apps/server/dist/start.js')).toBe('/home/[user]/rungebot/apps/server/dist/start.js');
    expect(redactTelemetryPath('node:internal/modules/cjs/loader')).toBe('node:internal/modules/cjs/loader');
  });

  it('removes the first folder of a relative path that climbs out of the working folder, where the user may be', () => {
    // posthog-node makes /home/sebas/app/main.js relative to a working folder under /home.
    expect(redactTelemetryPath('../../../../sebas/app/main.js')).toBe('../../../../[dir]/app/main.js');
    expect(redactTelemetryPath('..\\..\\sebas\\app\\main.js')).toBe('..\\..\\[dir]\\app\\main.js');
    expect(redactTelemetryPath('../main.js')).toBe('../main.js');
    expect(redactTelemetryPath('apps/server/dist/start.js')).toBe('apps/server/dist/start.js');
  });
});

describe('redactExceptionProperties', () => {
  it('redacts messages, frames, and source lines, and keeps chunk IDs, labels, and the other properties', () => {
    const chunkId = '0197e6db-9a73-7b91-9e80-4e1b7158db5c';
    const properties = {
      $exception_level: 'error',
      $exception_list: [{
        type: 'Error',
        value: 'token=abc123 for @streamer',
        mechanism: { type: 'generic', handled: true },
        stacktrace: {
          type: 'raw',
          frames: [{
            filename: '../../Users/sebas/AppData/server.js',
            abs_path: 'C:\\Users\\sebas\\AppData\\server.js',
            function: 'login',
            lineno: 10,
            in_app: true,
            platform: 'node:javascript',
            chunk_id: chunkId,
            context_line: 'const header = "Bearer abcdef";',
            pre_context: ['// streamer'],
          }],
        },
      }],
      distinct: 'install-1',
      $lib: 'posthog-node',
    };
    const redacted = redactExceptionProperties(properties, ['streamer']);
    const [exception] = redacted.$exception_list;
    const [frame] = exception.stacktrace.frames;
    expect(exception.value).toBe('token=[redacted] for @[redacted]');
    expect(frame).toEqual({
      filename: '../../Users/[user]/AppData/server.js',
      abs_path: 'C:\\Users\\[user]\\AppData\\server.js',
      function: 'login',
      lineno: 10,
      in_app: true,
      platform: 'node:javascript',
      chunk_id: chunkId,
      context_line: 'const header = "Bearer [redacted]";',
      pre_context: ['// [redacted]'],
    });
    expect(redacted).toMatchObject({ $exception_level: 'error', distinct: 'install-1', $lib: 'posthog-node' });
    expect(properties.$exception_list[0].value).toBe('token=abc123 for @streamer');
  });
});
