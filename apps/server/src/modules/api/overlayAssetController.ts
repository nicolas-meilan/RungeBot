import { Controller, Get, Inject, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { OverlayAssetLibrary } from '@runge-bot/db/overlayAssets';
import { OVERLAY_ASSETS, REPOSITORIES } from '../tokens';

/**
 * The overlay files, public under their random storage key (only an overlay config reveals it).
 * Served from disk with range requests, so videos can seek without loading the whole file.
 */
@Controller('overlay-assets')
export class OverlayAssetController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(OVERLAY_ASSETS) private readonly library: OverlayAssetLibrary,
  ) {}

  @Get(':storageKey')
  async get(@Param('storageKey') storageKey: string, @Res() response: Response): Promise<void> {
    const file = this.library.filePath(storageKey);
    const asset = file && await this.repos.overlay.getAssetByStorageKey(storageKey);
    if (!file || !asset) throw new NotFoundException('Overlay file not found.');
    await new Promise<void>((resolve, reject) => {
      response.sendFile(file, {
        headers: {
          'Content-Type': asset.mediaType,
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `inline; filename="${asset.originalName.replace(/[^\x20-\x7e]|["\\]/g, '_')}"`,
        },
        maxAge: '365d',
        immutable: true,
      }, (error) => {
        if (!error) resolve();
        else if (response.headersSent) resolve();
        else reject(new NotFoundException('Overlay file not found.'));
      });
    });
  }
}
