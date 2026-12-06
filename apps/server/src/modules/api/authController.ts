import type { ServerResponse } from 'http';
import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Query, Res, UseGuards,
} from '@nestjs/common';
import {
  BeginLoginResult, LoginError, LoginFlow, LoginRequest, LoginStatus,
} from '@twitch-bot/twitch/loginFlow';
import { handleLoginCallback, LoginCallbackQuery, LoginPage, loginErrorPage } from '@twitch-bot/twitch/loginPages';
import { LocalRequestsGuard } from './localRequestsGuard';

const sendPage = (res: ServerResponse, { status, html }: LoginPage): void => {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
};

const readLoginRequest = (input: unknown): LoginRequest => {
  const { role, username, channel } = (input ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return { role: text(role) as LoginRequest['role'], username: text(username) ?? '', channel: text(channel) };
};

/**
 * Twitch logins through the server. A browser opens /auth/twitch/login, Twitch redirects to
 * /auth/twitch/callback; scripts start a login with POST /auth/twitch/logins and follow it with
 * GET /auth/twitch/logins/:id.
 */
@Controller('auth/twitch')
@UseGuards(LocalRequestsGuard)
export class AuthController {
  constructor(@Inject(LoginFlow) private readonly logins: LoginFlow) {}

  /** Sends the browser to Twitch. It always asks Twitch, so only that account can change anything. */
  @Get('login')
  async login(@Query() query: Record<string, unknown>, @Res() res: ServerResponse): Promise<void> {
    try {
      const result = await this.logins.begin(readLoginRequest(query), { reuseStoredTokens: false });
      if (result.status === 'pending') {
        res.writeHead(302, { Location: result.url }).end();
        return;
      }
      sendPage(res, loginErrorPage(new LoginError('The login did not start.')));
    } catch (error) {
      sendPage(res, loginErrorPage(error));
    }
  }

  @Get('callback')
  async callback(@Query() query: LoginCallbackQuery, @Res() res: ServerResponse): Promise<void> {
    sendPage(res, await handleLoginCallback(this.logins, query));
  }

  /** Starts a login for a script: "ready" when the stored tokens already have every scope. */
  @Post('logins')
  @HttpCode(200)
  async begin(@Body() body: unknown): Promise<BeginLoginResult> {
    try {
      return await this.logins.begin(readLoginRequest(body));
    } catch (error) {
      if (error instanceof LoginError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('logins/:id')
  status(@Param('id') id: string): LoginStatus {
    const status = this.logins.status(id);
    if (!status) throw new NotFoundException('This login is unknown or expired');
    return status;
  }
}
