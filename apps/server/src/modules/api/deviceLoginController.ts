import type { IncomingMessage, ServerResponse } from 'http';
import {
  BadRequestException, Body, CanActivate, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, Injectable,
  NotFoundException, Param, Post, Req, Res, UseGuards,
} from '@nestjs/common';
import { getAppConfig } from '@runge-bot/config/appConfig';
import {
  deviceLoginRequestSchema, type DeviceLoginRequest, type DeviceLoginStart, type DeviceLoginState,
} from '@runge-bot/contracts/deviceLogin';
import logger from '@runge-bot/core/utils/logger';
import { DeviceLoginFlow } from '@runge-bot/twitch/deviceLogin';
import { LoginError, UNKNOWN_LOGIN_MESSAGE } from '@runge-bot/twitch/loginFlow';
import { ZodBody } from './channels/validation';
import { PanelSessions } from './panelSessions';
import { type ApiRequest, isLocalRequest, isSameOriginWrite } from './requests';

/**
 * Only the desktop app logs in with a code: Twitch's Device Code Flow needs its public app, and its server answers this
 * computer only. A page of another site cannot start or follow one.
 */
@Injectable()
export class DeviceLoginGuard implements CanActivate {
  canActivate(context: Parameters<CanActivate['canActivate']>[0]): boolean {
    if (getAppConfig().distribution !== 'desktop') throw new NotFoundException();
    const request = context.switchToHttp().getRequest<ApiRequest>();
    if (!isLocalRequest(request) || !isSameOriginWrite(request)) throw new ForbiddenException('Logins with a code are for this computer only');
    return true;
  }
}

/**
 * The desktop app's Twitch logins with a code. The panel shows the code and asks here, every few seconds, whether the
 * person authorized it on Twitch's activation page. The ID is a secret: only the window that started a login follows
 * it. When the panel's login ends, the answer itself opens the session (its cookie), so no other process or browser
 * ever has it.
 */
@Controller('auth/twitch/device')
@UseGuards(DeviceLoginGuard)
export class DeviceLoginController {
  constructor(
    @Inject(DeviceLoginFlow) private readonly logins: DeviceLoginFlow,
    @Inject(PanelSessions) private readonly sessions: PanelSessions,
  ) {}

  @Post()
  @HttpCode(200)
  async start(@Body(new ZodBody(deviceLoginRequestSchema)) body: DeviceLoginRequest): Promise<DeviceLoginStart> {
    try {
      return await this.logins.begin(body);
    } catch (error) {
      if (error instanceof LoginError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get(':id')
  async state(@Param('id') id: string, @Req() req: IncomingMessage, @Res({ passthrough: true }) res: ServerResponse): Promise<DeviceLoginState> {
    res.setHeader('Cache-Control', 'no-store');
    const state = await this.logins.poll(id);
    if (!state) throw new NotFoundException(UNKNOWN_LOGIN_MESSAGE);
    if (state.status !== 'done') return state;
    const { outcome } = state;
    if (outcome.kind === 'account') return { status: 'done', account: outcome.result.account.twitchUsername };
    // Logging in again (missing permissions) replaces the window's session.
    const previous = await this.sessions.fromRequest(req);
    if (previous) await this.sessions.delete(previous.id);
    res.setHeader('Set-Cookie', this.sessions.cookie(await this.sessions.create(outcome.identity, outcome.accountId)));
    logger.info(`${outcome.identity.login} logged in to the panel with a code.`);
    return { status: 'done', account: outcome.identity.login };
  }

  @Delete(':id')
  @HttpCode(204)
  cancel(@Param('id') id: string): void {
    this.logins.cancel(id);
  }
}
