import axios from 'axios';
import { BATTLE_CATALOG_URL, readBattleCatalog, type Battle, type BattleList } from '@runge-bot/contracts/giveaway';
import logger from '@runge-bot/core/utils/logger';

const REQUEST_TIMEOUT_MS = 5_000;
const MAX_BYTES = 256 * 1024;
const CACHE_MS = 60 * 60_000;

/**
 * The battles of the website, so a new one needs no new version of RungeBot. Asked at most once an hour while somebody
 * looks for them; when it cannot be read, the last good answer goes on.
 */
export class BattleCatalog {
  private battles: Battle[] | undefined;
  private expiresAt = 0;
  private loading: Promise<void> | undefined;

  async list(): Promise<BattleList> {
    if (Date.now() >= this.expiresAt) await (this.loading ??= this.load().finally(() => { this.loading = undefined; }));
    return { battles: this.battles ?? [], failed: !this.battles };
  }

  async find(id: string): Promise<Battle | undefined> {
    return (await this.list()).battles.find((battle) => battle.id === id);
  }

  private async load(): Promise<void> {
    try {
      const { data } = await axios.get<unknown>(BATTLE_CATALOG_URL, { timeout: REQUEST_TIMEOUT_MS, maxContentLength: MAX_BYTES, maxRedirects: 0, responseType: 'json' });
      this.battles = readBattleCatalog(data);
      this.expiresAt = Date.now() + CACHE_MS;
    } catch (error) {
      logger.warn(`Could not read the battles of the giveaways: ${error instanceof Error ? error.message.slice(0, 200) : 'unknown error'}`);
    }
  }
}
