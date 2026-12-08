import type { ServerResponse } from 'http';
import { Controller, Get, Inject, NotFoundException, Param, Res } from '@nestjs/common';
import type { Repositories } from '@runge-bot/core/domain/ports';
import { REPOSITORIES } from '../tokens';
import { OverlayAssetStore } from '../../services/overlayAssetStore';

/** Public immutable files referenced by random UUID URLs in an overlay configuration. */
@Controller('overlay-assets')
export class OverlayAssetController {
  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(OverlayAssetStore) private readonly assets: OverlayAssetStore,
  ) {}

  @Get(':storageKey')
  async get(@Param('storageKey') storageKey: string, @Res({ passthrough: true }) response: ServerResponse): Promise<Buffer> {
    if (!/^[0-9a-f-]{36}$/i.test(storageKey)) throw new NotFoundException('Overlay asset not found.');
    const asset = await this.repos.overlay.getAssetByKey(storageKey);
    if (!asset) throw new NotFoundException('Overlay asset not found.');
    let contents: Buffer;
    try {
      contents = await this.assets.read(asset.overlayId, asset.storageKey);
    } catch {
      throw new NotFoundException('Overlay asset not found.');
    }
    response.setHeader('Content-Type', asset.mediaType);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    response.setHeader('Content-Disposition', `inline; filename="${asset.originalName.replace(/["\\\r\n]/g, '_')}"`);
    if (asset.mediaType === 'text/html') {
      response.setHeader('Content-Security-Policy', "sandbox allow-scripts; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:; connect-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors *");
      response.setHeader('Referrer-Policy', 'no-referrer');
    }
    return contents;
  }
}
