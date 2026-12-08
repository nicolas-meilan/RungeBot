import type { ServerResponse } from 'http';
import {
  Controller, Get, Headers, Inject, InternalServerErrorException, NotFoundException, Param, Res,
} from '@nestjs/common';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import { REPOSITORIES } from '../tokens';
import { renderOverlayPage } from './overlayPage';

/** Serves each channel's overlay page at /overlay/<overlay_token>. */
@Controller('overlay')
export class OverlayController {
  constructor(@Inject(REPOSITORIES) private readonly repos: Repositories) {}

  @Get(':token')
  async page(
    @Param('token') token: string,
    @Headers('host') host: string | undefined,
    // Only the page is HTML: errors keep Nest's JSON body and content type.
    @Res({ passthrough: true }) res: ServerResponse,
  ): Promise<string> {
    let channelId: number | undefined;
    try {
      channelId = await this.repos.channels.getChannelIdByOverlayToken(token);
    } catch (error) {
      logger.error('Could not look up the overlay token:', error instanceof Error ? error.message : error);
      throw new InternalServerErrorException('Error loading the overlay');
    }
    if (channelId === undefined) throw new NotFoundException('Page not found');
    try {
      const html = await renderOverlayPage(token, host);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return html;
    } catch (error) {
      logger.error('Could not read the overlay page:', error instanceof Error ? error.message : error);
      throw new InternalServerErrorException('Error reading the HTML file');
    }
  }

  /** Public read-only configuration endpoint. The random overlay token is its bearer credential. */
  @Get(':token/config')
  async config(@Param('token') token: string, @Res({ passthrough: true }) response: ServerResponse) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const channelId = await this.repos.channels.getChannelIdByOverlayToken(token);
    if (channelId === undefined) throw new NotFoundException('Overlay not found.');
    const [settings, events] = await Promise.all([
      this.repos.overlay.getSettings(channelId),
      this.repos.overlay.listEvents(channelId),
    ]);
    if (!settings) throw new NotFoundException('Overlay not found.');
    return {
      width: settings.width,
      height: settings.height,
      events: events.map((event) => ({
        ...event,
        actions: event.actions.map((action) => ({
          ...action,
          assets: action.assets.map(({ storageKey, ...asset }) => ({ ...asset, url: `/overlay-assets/${storageKey}` })),
        })),
      })),
    };
  }
}
