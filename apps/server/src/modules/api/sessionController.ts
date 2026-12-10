import type { ServerResponse } from 'http';
import { Body, Controller, Get, HttpCode, Inject, Optional, Post, Put, Res, UseGuards } from '@nestjs/common';
import { setUsernameSchema, type AccountProfile, type Session, type SetUsername } from '@runge-bot/contracts/session';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { Services } from '@runge-bot/core/useCases/index';
import logger from '@runge-bot/core/utils/logger';
import { revokeAccessToken } from '@runge-bot/twitch/auth';
import type { BotControl } from '../bot/botControl';
import { BOT_CONTROL, REPOSITORIES, SERVICES } from '../tokens';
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
    @Optional() @Inject(BOT_CONTROL) private readonly bot: BotControl | undefined,
  ) {}

  @Get()
  async get(@CurrentSession() session: PanelSession): Promise<Session> {
    const profile = await runUseCase(() => this.services.accounts.getProfile(session.userId));
    const publicId = await runUseCase(() => this.services.accounts.getPublicId(session.userId));
    return {
      user: { id: publicId, twitchId: session.twitchId, login: session.login, ...profile },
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
