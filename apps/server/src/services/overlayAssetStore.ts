import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import path from 'path';
import { getOverlayAssetsDir } from '@runge-bot/config/paths';

/** Files stay outside SQLite and are partitioned by the channel database ID. */
export class OverlayAssetStore {
  private filePath(_channelId: number, storageKey: string): string {
    if (!/^[0-9a-f-]{36}$/i.test(storageKey)) throw new Error('Invalid overlay asset key.');
    return path.join(getOverlayAssetsDir(), storageKey);
  }

  async write(channelId: number, storageKey: string, contents: Buffer): Promise<void> {
    const file = this.filePath(channelId, storageKey);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents, { flag: 'wx', mode: 0o600 });
  }

  read(channelId: number, storageKey: string): Promise<Buffer> {
    return readFile(this.filePath(channelId, storageKey));
  }

  async remove(channelId: number, storageKey: string): Promise<void> {
    await rm(this.filePath(channelId, storageKey), { force: true });
  }
}
