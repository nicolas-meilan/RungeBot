import type { ServerResponse } from 'http';
import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Query, Res, UseGuards,
} from '@nestjs/common';
import {
  BeginLoginResult, LoginError, LoginFlow, LoginRequest, LoginStatus,
} from '@twitch-bot/twitch/loginFlow';
import {
  handleLoginCallback, LoginCallbackQuery, LoginPage, loginErrorPage, panelLoginPage,
} from '@twitch-bot/twitch/loginPages';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import { PanelLoginFlow } from '@twitch-bot/twitch/panelLogin';
import { REPOSITORIES } from '../tokens';
import { AccountLoginGuard } from './accountLoginGuard';
import { PanelSessions } from './panelSessions';

const sendPage = (res: ServerResponse, { status, html }: LoginPage): void => {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
};

const readLoginRequest = (input: unknown): LoginRequest => {
  const { role, username, channel } = (input ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return { role: text(role) as LoginRequest['role'], username: text(username) ?? '', channel: text(channel) };
};

/**
 * Twitch logins through the server, all redirected to /auth/twitch/callback:
 * - The panel: GET /auth/twitch/panel, for anyone; the session cookie says who it is.
 * - The accounts that run a channel (AccountLoginGuard): a browser opens /auth/twitch/login; scripts
 *   start a login with POST /auth/twitch/logins and follow it with GET /auth/twitch/logins/:id.
 */
@Controller('auth/twitch')
export class AuthController {
  constructor(
    @Inject(LoginFlow) private readonly logins: LoginFlow,
    @Inject(PanelLoginFlow) private readonly panelLogins: PanelLoginFlow,
    @Inject(PanelSessions) private readonly sessions: PanelSessions,
    @Inject(REPOSITORIES) private readonly repos: Repositories,
  ) {}

  /** Sends the browser to Twitch to log in to the panel; afterwards it goes back to `returnTo` (a path of this server). */
  @Get('panel')
  panel(@Query('returnTo') returnTo: unknown, @Res() res: ServerResponse): void {
    const { url } = this.panelLogins.begin(typeof returnTo === 'string' ? returnTo : undefined);
    res.writeHead(302, { Location: url }).end();
  }

  /** Sends the browser to Twitch. It always asks Twitch, so only that account can change anything. */
  @Get('login')
  @UseGuards(AccountLoginGuard)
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

  /** Open to anyone: only the browser that started a login has its `state`. */
  @Get('callback')
  async callback(@Query() query: LoginCallbackQuery, @Res() res: ServerResponse): Promise<void> {
    if (this.panelLogins.owns(query.state)) {
      await this.panelCallback(query, res);
      return;
    }
    sendPage(res, await handleLoginCallback(this.logins, query));
  }

  /** Starts a login for a script: "ready" when the stored tokens already have every scope. */
  @Post('logins')
  @HttpCode(200)
  @UseGuards(AccountLoginGuard)
  async begin(@Body() body: unknown): Promise<BeginLoginResult> {
    try {
      return await this.logins.begin(readLoginRequest(body));
    } catch (error) {
      if (error instanceof LoginError) throw new BadRequestException(error.message);
      throw error;
    }
  }

  @Get('logins/:id')
  @UseGuards(AccountLoginGuard)
  status(@Param('id') id: string): LoginStatus {
    const status = this.logins.status(id);
    if (!status) throw new NotFoundException('This login is unknown or expired');
    return status;
  }

  /**
   * Opens the panel session and sends the browser back to the panel (or shows who logged in). Anyone
   * who logs in gets an account (a generic username the panel asks them to change).
   */
  private async panelCallback(query: LoginCallbackQuery, res: ServerResponse): Promise<void> {
    try {
      if (query.error) throw this.panelLogins.fail(query.state, query.error_description || query.error);
      const { identity, returnTo } = await this.panelLogins.complete(query.state, query.code);
      const account = await this.repos.users.ensureUser(identity.twitchId, identity.login);
      res.setHeader('Set-Cookie', this.sessions.cookie(this.sessions.create(identity, account.id)));
      if (returnTo) {
        res.writeHead(302, { Location: returnTo }).end();
        return;
      }
      sendPage(res, panelLoginPage(identity.login));
    } catch (error) {
      sendPage(res, loginErrorPage(error));
    }
  }
}
