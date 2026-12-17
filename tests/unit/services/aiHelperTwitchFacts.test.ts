import { describe, expect, it } from 'vitest';
import type { HttpClient } from '@runge-bot/core/domain/http';
import { executeChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import { readTwitchFacts, requireShownFacts, writeTwitchFacts } from '@runge-bot/core/services/aiHelper/twitchFacts';

// The model writes {TWITCH.game}, and the request and the template are written for it: they run in the real engine here.

const NOW = Date.parse('2026-12-16T12:00:00Z');

const run = async (text: string, data: unknown, otherwise?: string) => {
  const { response, request } = writeTwitchFacts(text, otherwise)!;
  const asked: string[] = [];
  const http: HttpClient = { request: async ({ url }) => {
    asked.push(url);
    return { status: 200, data };
  } };
  // The tokens and IDs of the channel are not what is tested.
  const url = request.url.replace('{TWITCH_BROADCASTER_ID}', '1001');
  const said = await executeChatCommandDefinition({ response, request: { ...request, url, headers: {} } }, '', {
    http, runtimeContext: { USER: { id: '7', displayName: 'Ana' }, TIMESTAMP: NOW },
  });
  return { said, url: asked[0] };
};

const followed = { total: 5, data: [{ followed_at: '2026-10-13T12:00:00Z' }] };

describe('AI helper Twitch facts', () => {
  it('says how long somebody has been following, or that they do not', async () => {
    const { said, url } = await run('Hace {TWITCH.followed_for} que me sigues, {USER.displayName}', followed, 'No me sigues / todavía');
    expect(url).toBe('https://api.twitch.tv/helix/channels/followers?broadcaster_id=1001&user_id=7');
    expect(said).toMatch(/^Hace 2 meses.* que me sigues, Ana$/);
    expect((await run('Hace {TWITCH.followed_for}', { total: 5, data: [] }, 'No me sigues / todavía')).said).toBe('No me sigues / todavía');
    expect((await run('You have followed for {TWITCH.followed_for}', followed)).said).toMatch(/2 months/);
  });

  it('repairs what models write around it', async () => {
    const { said } = await run('Hace {TWITCH.followed_for}', followed);
    for (const text of ['Hace {USER.followed_for}', 'Hace TWITCH.followed_for', 'Hace {compareDate=({TWITCH.followed_for}, {TIMESTAMP}, es)}', 'Hace {compareDate=({TIMESTAMP}, {USER.followed_for}, es)}']) {
      expect((await run(text, followed)).said, text).toBe(said);
    }
  });

  it('uses the request that has all of them', async () => {
    const stream = { data: [{ game_name: 'Chess', viewer_count: 12 }] };
    expect(await run('{TWITCH.game}', stream)).toEqual({ said: 'Chess', url: 'https://api.twitch.tv/helix/channels?broadcaster_id=1001' });
    expect(await run('{TWITCH.game}: {TWITCH.viewers}', stream)).toEqual({ said: 'Chess: 12', url: 'https://api.twitch.tv/helix/streams?user_id=1001' });
    expect((await run('{TWITCH.followers}', followed)).said).toBe('5');
    expect(() => writeTwitchFacts('{TWITCH.game} {TWITCH.followers}')).toThrow(/cannot show TWITCH\.game and TWITCH\.followers together/);
    expect(() => writeTwitchFacts('{TWITCH.mood}')).toThrow(/TWITCH\.mood does not exist/);
    expect(() => writeTwitchFacts('{if=({TWITCH.uptime} > 3 / a / b)}')).toThrow(/cannot be compared/);
    expect(writeTwitchFacts('Hola {USER.displayName}')).toBeUndefined();
  });

  it('gives an alert what its command found out, and nothing else', () => {
    const uptime = writeTwitchFacts('En vivo hace {TWITCH.uptime}')!;
    expect(readTwitchFacts('{TWITCH.uptime} {TWITCH.game}')).toBe('{SILENT_RESPONSE} {ENDPOINT_RESPONSE.data.0.game_name}');
    expect(() => requireShownFacts('{TWITCH.uptime}', uptime)).not.toThrow();
    expect(() => requireShownFacts('{TWITCH.followed_for}', uptime)).toThrow(/is empty in this alert/);
    expect(() => requireShownFacts('{TWITCH.game}', { response: 'Hola' })).toThrow(/is empty in this alert/);
    expect(() => requireShownFacts('{TWITCH.game}')).toThrow(/is empty in this alert/);
    expect(() => requireShownFacts('{RESPONSE}')).not.toThrow();
  });
});
