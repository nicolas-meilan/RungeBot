import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BATTLE_CONTRACT } from '@runge-bot/contracts/battle';
import { BATTLE_CATALOG_VERSION, readBattleCatalog } from '@runge-bot/contracts/giveaway';

const app = path.resolve(process.cwd(), 'apps/giveaways');
const catalog: unknown = JSON.parse(readFileSync(path.join(app, 'public/catalog.json'), 'utf8'));

describe('the published catalog of battles', () => {
  const battles = readBattleCatalog(catalog);

  it('has every battle of the app, and the app reads them all', () => {
    const folders = readdirSync(app).filter((name) => existsSync(path.join(app, name, 'index.html')));
    expect(battles.map(({ id }) => id).sort()).toEqual(folders.sort());
    expect((catalog as { version: number; battles: unknown[] }).version).toBe(BATTLE_CATALOG_VERSION);
    expect((catalog as { battles: { contract: number }[] }).battles.every(({ contract }) => contract === BATTLE_CONTRACT)).toBe(true);
  });

  it('starts with the dragon and the kraken, and ends with the holidays: the panel shows them in this order', () => {
    const ids = battles.map(({ id }) => id);
    expect(ids.slice(0, 2)).toEqual(['dragon', 'kraken']);
    expect(ids.slice(-2)).toEqual(['santa', 'newyear']);
  });

  it.each(battles)('$id has its page, its picture, and its names', ({ id, url, thumbnail, name, fighters }) => {
    expect(url).toBe(`https://rungebot.app/giveaways/${id}/`);
    expect(thumbnail).toBe(`https://rungebot.app/giveaways/${id}/thumbnail.webp`);
    expect(existsSync(path.join(app, id, 'index.html'))).toBe(true);
    expect(existsSync(path.join(app, 'public', id, 'thumbnail.webp'))).toBe(true);
    expect([name.es, name.en, fighters.es, fighters.en].every(Boolean)).toBe(true);
  });
});
