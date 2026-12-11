import type { ServerResponse } from 'http';
import { Body, Controller, Get, HttpCode, Inject, Optional, Post, Put, Res, UseGuards } from '@nestjs/common';
import {
  acceptTermsSchema,
  setShareStatsSchema,
  setUsernameSchema,
  type AcceptTerms,
  type AccountConsent,
  type AccountProfile,
  type PanelTelemetry,
  type Session,
  type SetShareStats,
  type SetUsername,
} from '@runge-bot/contracts/session';
import { getAppConfig } from '@runge-bot/config/appConfig';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import logger from '@runge-bot/core/utils/logger';
import { revokeAccessToken } from '@runge-bot/twitch/auth';
import type { BotControl } from '../bot/botControl';
import type { ServerTelemetry } from '../../services/telemetry';
import { BOT_CONTROL, REPOSITORIES, SERVICES, TELEMETRY } from '../tokens';
import { runUseCase, ZodBody } from './channels/validation';
import { PanelAccess } from './panelAccess';
import { CurrentSession, PanelGuard } from './panelGuard';
import { PanelSession, PanelSessions } from './panelSessions';

/** The panel session: who is logged in and what they can manage. The login is GET /auth/twitch/panel. */
@Controller('api/session')
@UseGuards(PanelGuard)
export class SessionController {
  constructor(
    @Inject(PanelSessions) private readonly sessions: PanelSessions,
    @Inject(PanelAccess) private readonly access: PanelAccess,
    @Inject(SERVICES) private readonly services: Services,
    @Inject(REPOSITORIES) private readonly repos: Repositories,
    @Inject(TELEMETRY) private readonly telemetry: ServerTelemetry,
    @Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined,
  ) {}

  @Get()
  async get(@CurrentSession() session: PanelSession): Promise<Session> {
    const profile = await runUseCase(() => this.services.accounts.getProfile(session.userId));
    const publicId = await runUseCase(() => this.services.accounts.getPublicId(session.userId));
    const { termsAcceptedVersion, shareStats } = await runUseCase(() => this.services.accounts.getConsent(session.userId));
    return {
      user: { id: publicId, twitchId: session.twitchId, login: session.login, ...profile, termsAcceptedVersion, shareStats },
      channels: (await this.access.listChannels(session)).map(({ id, name, access, bot, broadcasterConnected, ready }) => ({
        id, name, access, bot, broadcasterConnected, ready,
      })),
    };
  }

  /** Changes the person's username in the bot (any name not taken). */
  @Put('username')
  async setUsername(
    @CurrentSession() session: PanelSession,
    @Body(new ZodBody(setUsernameSchema)) body: SetUsername,
  ): Promise<AccountProfile> {
    return runUseCase(() => this.services.accounts.setUsername(session.userId, body.username));
  }

  /**
   * Accepts the terms (the panel sends the version it shows) with the statistics switch beside them. The first
   * acceptance of an installation lets its telemetry start at once.
   */
  @Put('terms')
  async acceptTerms(
    @CurrentSession() session: PanelSession,
    @Body(new ZodBody(acceptTermsSchema)) body: AcceptTerms,
  ): Promise<AccountConsent> {
    const consent = await runUseCase(() => this.services.accounts.acceptTerms(session.userId, body.version, body.shareStats));
    await this.telemetry.refreshConsent();
    this.telemetry.track('terms_accepted', { version: consent.termsAcceptedVersion ?? undefined, share_stats: consent.shareStats, channel_id: consent.telemetryId, platform: 'twitch' });
    return { termsAcceptedVersion: consent.termsAcceptedVersion, shareStats: consent.shareStats };
  }

  /** Turns the account's statistics on or off. Turning them off is the last thing of it that is sent. */
  @Put('share-stats')
  async setShareStats(
    @CurrentSession() session: PanelSession,
    @Body(new ZodBody(setShareStatsSchema)) body: SetShareStats,
  ): Promise<AccountConsent> {
    const before = await runUseCase(() => this.services.accounts.getConsent(session.userId));
    if (before.shareStats && !body.shareStats) {
      this.telemetry.track('stats_disabled', { scope: 'account', channel_id: before.telemetryId, platform: 'twitch' });
    }
    const consent = await runUseCase(() => this.services.accounts.setShareStats(session.userId, body.shareStats));
    return { termsAcceptedVersion: consent.termsAcceptedVersion, shareStats: consent.shareStats };
  }

  /** Whether this panel sends its anonymous usage: the installation sends, and the account accepted and shares. */
  @Get('telemetry')
  async getTelemetry(@CurrentSession() session: PanelSession): Promise<PanelTelemetry> {
    const consent = await runUseCase(() => this.services.accounts.getConsent(session.userId));
    const installationId = this.telemetry.installationId();
    const { key, host } = getAppConfig().telemetry;
    if (!this.telemetry.isActive() || !installationId || !key || !consent.termsAcceptedVersion || !consent.shareStats) return { enabled: false };
    return { enabled: true, key, host, installationId, accountId: consent.telemetryId };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@CurrentSession() session: PanelSession, @Res({ passthrough: true }) res: ServerResponse): Promise<void> {
    await this.sessions.delete(session.id);
    res.setHeader('Set-Cookie', this.sessions.cookie());
    logger.info(`${session.login} logged out of the panel.`);
  }

  /**
   * Disconnects the account from the bot: revokes its token at Twitch, deletes its tokens and every
   * panel session of it, and stops the channels it is the broadcaster or the bot of (their data stays).
   * Logging in again connects it back.
   */
  @Post('disconnect')
  @HttpCode(204)
  async disconnect(@CurrentSession() session: PanelSession, @Res({ passthrough: true }) res: ServerResponse): Promise<void> {
    const tokens = await this.repos.tokens.loadAccountTokens(session.twitchId);
    if (tokens) await revokeAccessToken(tokens.access_token);
    await runUseCase(() => this.services.accounts.disconnect(session.twitchId));
    await this.bot?.stopAccountChannels(session.twitchId);
    res.setHeader('Set-Cookie', this.sessions.cookie());
    logger.info(`${session.login} disconnected their account from the bot.`);
  }
}
