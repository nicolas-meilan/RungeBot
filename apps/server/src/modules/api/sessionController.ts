import type { ServerResponse } from 'http';
import { Controller, Get, HttpCode, Inject, Post, Res, UseGuards } from '@nestjs/common';
import type { Session } from '@twitch-bot/contracts/session';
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
  ) {}

  @Get()
  async get(@CurrentSession() session: PanelSession): Promise<Session> {
    return { user: { twitchId: session.twitchId, login: session.login }, channels: await this.access.listChannels(session) };
  }

  @Post('logout')
  @HttpCode(204)
  logout(@CurrentSession() session: PanelSession, @Res({ passthrough: true }) res: ServerResponse): void {
    this.sessions.delete(session.id);
    res.setHeader('Set-Cookie', this.sessions.cookie());
  }
}
