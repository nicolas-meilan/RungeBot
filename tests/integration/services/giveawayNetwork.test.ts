import { afterEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { BATTLE_CATALOG_URL } from '@runge-bot/contracts/giveaway';
import { fetchAvatars } from '@runge-bot/twitch/avatars';
import { BattleCatalog } from '../../../apps/server/src/services/battleCatalog';
import { DRAGON, mockBattleCatalog } from '../../helpers/giveaways';
import { useMockNetwork } from '../../helpers/network';

// What a giveaway asks for outside: the battles, to the website, and the avatars, to Twitch.

const network = useMockNetwork();
const USERS = 'https://api.twitch.tv/helix/users';

afterEach(() => {
  vi.useRealTimers();
});

describe('avatars', () => {
  it('asks Twitch for them by ID, and says which accounts have none', async () => {
    let asked: Request | undefined;
    network.use(http.get(USERS, ({ request }) => {
      asked = request;
      return HttpResponse.json({ data: [{ id: '1', profile_image_url: 'https://static-cdn.jtvnw.net/ana.png' }, { id: '2', profile_image_url: '' }, { id: '3', profile_image_url: 'http://insecure.example/a.png' }] });
    }));
    await expect(fetchAvatars(['1', '2', '3', '4'], 'secret')).resolves.toEqual(new Map([['1', 'https://static-cdn.jtvnw.net/ana.png'], ['2', null], ['3', null], ['4', null]]));
    expect(new URL(asked!.url).searchParams.getAll('id')).toEqual(['1', '2', '3', '4']);
    expect(asked!.headers.get('authorization')).toBe('Bearer secret');
  });

  it('never fails, and never asks for more than Twitch gives', async () => {
    let ids: string[] = [];
    network.use(http.get(USERS, ({ request }) => {
      ids = new URL(request.url).searchParams.getAll('id');
      return HttpResponse.json({ status: 429 }, { status: 429 });
    }));
    await expect(fetchAvatars(Array.from({ length: 150 }, (_, i) => String(i)), 'secret')).resolves.toBeUndefined();
    expect(ids).toHaveLength(100);
    network.use(http.get(USERS, () => HttpResponse.json({ unexpected: true })));
    await expect(fetchAvatars(['1'], 'secret')).resolves.toBeUndefined();
  });
});

describe('the catalog of battles', () => {
  it('is asked once an hour, and the last good one goes on when the website fails', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const calls = mockBattleCatalog(network);
    const catalog = new BattleCatalog();
    await Promise.all([catalog.list(), catalog.list()]);
    await expect(catalog.find('dragon')).resolves.toEqual(DRAGON);
    await expect(catalog.find('nothing')).resolves.toBeUndefined();
    expect(calls.asked).toBe(1);
    vi.setSystemTime(Date.now() + 61 * 60_000);
    network.use(http.get(BATTLE_CATALOG_URL, () => HttpResponse.error()));
    await expect(catalog.list()).resolves.toEqual({ battles: [DRAGON], failed: false });
  });

  it('leaves out what this version cannot run or is not of the website, without losing the rest', async () => {
    const entry = { ...DRAGON, contract: 1 };
    network.use(http.get(BATTLE_CATALOG_URL, () => HttpResponse.json({ version: 1, battles: [
      { ...entry, id: 'future', contract: 2 },
      { ...entry, id: 'elsewhere', url: 'https://evil.example/giveaways/dragon/' },
      { ...entry, id: 'outside', url: 'https://rungebot.app/giveaways/../alert/' },
      { ...entry, id: 'plain', url: 'http://rungebot.app/giveaways/dragon/' },
      { ...entry, id: 'nameless', name: { es: 'Solo español' } },
      null, entry, { ...entry, name: { es: 'Otro', en: 'Other' } },
    ] })));
    await expect(new BattleCatalog().list()).resolves.toEqual({ battles: [DRAGON], failed: false });
  });
});
