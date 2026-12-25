import { http, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';
import { BATTLE_CONTRACT } from '@runge-bot/contracts/battle';
import { BATTLE_CATALOG_URL } from '@runge-bot/contracts/giveaway';

export const DRAGON = {
  id: 'dragon',
  name: { es: 'Dragón', en: 'Dragon' },
  fighters: { es: 'Soldados', en: 'Soldiers' },
  url: 'https://rungebot.app/giveaways/dragon/',
  thumbnail: 'https://rungebot.app/giveaways/dragon/thumbnail.webp',
};

/** The website answers with one battle; counts how many times it was asked. */
export const mockBattleCatalog = (network: SetupServer): { asked: number } => {
  const calls = { asked: 0 };
  network.use(http.get(BATTLE_CATALOG_URL, () => {
    calls.asked += 1;
    return HttpResponse.json({ version: 1, battles: [{ ...DRAGON, contract: BATTLE_CONTRACT }] });
  }));
  return calls;
};
