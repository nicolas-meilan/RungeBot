import type { ServerResponse } from 'http';
import {
  Controller, Get, Headers, Inject, InternalServerErrorException, NotFoundException, Param, Res,
} from '@nestjs/common';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import logger from '@twitch-bot/core/utils/logger';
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
      return html;
    } catch (error) {
      logger.error('Could not read the overlay page:', error instanceof Error ? error.message : error);
      throw new InternalServerErrorException('Error reading the HTML file');
    }
  }
}
