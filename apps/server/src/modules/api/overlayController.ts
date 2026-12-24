import type { IncomingMessage, ServerResponse } from 'http';
import {
  Body, Controller, Get, Headers, HttpCode, Inject, InternalServerErrorException, NotFoundException, Param, Post, Req, Res,
} from '@nestjs/common';
import { overlayErrorReportSchema, type OverlayErrorReport, type OverlayPublicConfig } from '@runge-bot/contracts/overlay';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import type { ServerTelemetry } from '../../services/telemetry';
import { REPOSITORIES, TELEMETRY } from '../tokens';
import { ZodBody } from './channels/validation';
import { toTriggerAnswer } from './channels/overlayController';
import { getOverlayRedirect, renderOverlayPage } from './overlayPage';

/** How often one overlay may report an error. */
export const OVERLAY_ERROR_INTERVAL_MS = 10_000;
/** How many overlays' last reports are remembered. */
const MAX_REMEMBERED_OVERLAYS = 1000;

/** Serves each channel's overlay page at /overlay/<overlay_token>. */
@Controller('overlay')
export class OverlayController {
  /** When each overlay token last reported an error. */
  private readonly lastErrors = new Map<string, number>();

  constructor(
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(TELEMETRY) private readonly telemetry: ServerTelemetry,
  ) {}

  /**
   * An error of the overlay page (OBS gives no console): reported with the installation's telemetry when it sends and
   * the channel shares its statistics, at most once every 10 seconds per overlay. The token never leaves: it is taken
   * out of the text before the redactor (which hides the overlay routes too) sees it. Always 204.
   */
  @Post(':token/errors')
  @HttpCode(204)
  async reportError(@Param('token') token: string, @Body(new ZodBody(overlayErrorReportSchema)) report: OverlayErrorReport): Promise<void> {
    if (!this.telemetry.isActive()) return;
    const now = Date.now();
    if (now - (this.lastErrors.get(token) ?? -Infinity) < OVERLAY_ERROR_INTERVAL_MS) return;
    const channelId = await this.repos.channels.getChannelIdByOverlayToken(token);
    if (channelId === undefined) return;
    if (!(await this.repos.telemetry.getAccountConsent(channelId))?.shareStats) return;
    this.lastErrors.delete(token);
    this.lastErrors.set(token, now);
    if (this.lastErrors.size > MAX_REMEMBERED_OVERLAYS) this.lastErrors.delete(this.lastErrors.keys().next().value!);
    const withoutToken = (text: string) => text.split(token).join('[token]');
    const error = new Error(withoutToken(report.message));
    error.name = report.name ? withoutToken(report.name) : 'OverlayError';
    error.stack = report.stack ? withoutToken(report.stack) : `${error.name}: ${error.message}`;
    this.telemetry.captureError(error, { source: 'overlay', overlay_source: report.source });
  }

  @Get(':token')
  async page(
    @Param('token') token: string,
    @Headers('host') host: string | undefined,
    @Headers('sec-fetch-dest') destination: string | undefined,
    @Req() req: IncomingMessage,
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
    // Only the page of a source: the panel's preview is a frame that has to share the panel's origin.
    const redirect = destination === 'document' ? getOverlayRedirect(host, req.url ?? `/overlay/${token}`) : undefined;
    if (redirect) {
      res.statusCode = 302;
      res.setHeader('Location', redirect);
      return '';
    }
    try {
      const html = await renderOverlayPage(token, host);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      // Never the path (it has the token), but YouTube's player refuses a page that does not say its origin.
      res.setHeader('Referrer-Policy', 'origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return html;
    } catch (error) {
      logger.error('Could not read the overlay page:', error instanceof Error ? error.message : error);
      throw new InternalServerErrorException('Error reading the HTML file');
    }
  }

  /** The overlay's canvas and triggers, read by its page: the random token is the credential. */
  @Get(':token/config')
  async config(@Param('token') token: string, @Res({ passthrough: true }) response: ServerResponse): Promise<OverlayPublicConfig> {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const channelId = await this.repos.channels.getChannelIdByOverlayToken(token);
    if (channelId === undefined) throw new NotFoundException('Overlay not found.');
    const [settings, triggers] = await Promise.all([
      this.repos.overlay.getSettings(channelId),
      this.repos.overlay.listTriggers(channelId),
    ]);
    if (!settings) throw new NotFoundException('Overlay not found.');
    return {
      width: settings.width,
      height: settings.height,
      triggers: triggers.map(toTriggerAnswer),
    };
  }
}
