import type { IncomingMessage, ServerResponse } from 'http';
import {
  BadRequestException, Body, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import { missingScopes } from '@runge-bot/twitch/auth';
import {
  BeginLoginResult, LoginError, LoginFlow, LoginRequest, LoginStatus, UNKNOWN_LOGIN_MESSAGE,
} from '@runge-bot/twitch/loginFlow';
import {
  handleLoginCallback, LoginCallbackQuery, LoginPage, loginErrorMessage, loginErrorPage, panelLoginPage,
} from '@runge-bot/twitch/loginPages';
import { isLocalPath, PanelLoginFlow } from '@runge-bot/twitch/panelLogin';
import { AccountLoginGuard } from './accountLoginGuard';
import { PanelSessions } from './panelSessions';

const sendPage = (res: ServerResponse, { status, html }: LoginPage): void => {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
};

/** The query parameter that tells the panel why an account login failed. */
export const LOGIN_ERROR_PARAM = 'loginError';

/** `returnTo` (a path of this server) with the reason of a failed login, or without an old one. */
const returnPath = (returnTo: string, error?: string): string => {
  const url = new URL(returnTo, 'http://panel.local');
  if (error) url.searchParams.set(LOGIN_ERROR_PARAM, error);
  else url.searchParams.delete(LOGIN_ERROR_PARAM);
  return `${url.pathname}${url.search}${url.hash}`;
};

const redirect = (res: ServerResponse, location: string): void => {
  res.writeHead(302, { Location: location }).end();
};

const readLoginRequest = (input: unknown): LoginRequest => {
  const { role, username, channel } = (input ?? {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return { role: text(role) as LoginRequest['role'], username: text(username) ?? '', channel: text(channel) };
};

/**
 * Twitch logins through the server, all redirected to /auth/twitch/callback:
 * - The panel: GET /auth/twitch/panel, for anyone; it is also the broadcaster login (the account's
 *   tokens are stored and it gets its channel), and the session cookie says who it is.
 * - The accounts that run a channel (AccountLoginGuard): a browser opens /auth/twitch/login (the
 *   panel passes `returnTo` to come back to it, with `loginError` when it failed); scripts start a
 *   login with POST /auth/twitch/logins and follow it with GET /auth/twitch/logins/:id.
 */
@Controller('auth/twitch')
export class AuthController {
  constructor(
    @Inject(LoginFlow) private readonly logins: LoginFlow,
    @Inject(PanelLoginFlow) private readonly panelLogins: PanelLoginFlow,
    @Inject(PanelSessions) private readonly sessions: PanelSessions,
  ) {}

  /**
   * Sends the browser to Twitch to log in to the panel; afterwards it goes back to `returnTo` (a path
   * of this server). A browser that already has a session goes straight there.
   */
  @Get('panel')
  async panel(@Query('returnTo') returnTo: unknown, @Req() req: IncomingMessage, @Res() res: ServerResponse): Promise<void> {
    if (await this.sessions.fromRequest(req)) {
      redirect(res, isLocalPath(returnTo) ? returnPath(returnTo) : '/');
      return;
    }
    const { url } = this.panelLogins.begin(typeof returnTo === 'string' ? returnTo : undefined);
    redirect(res, url);
  }

  /**
   * Sends the browser to Twitch. It always asks Twitch, so only that account can change anything.
   * With `returnTo` (a path of this server) the browser comes back there, also when it fails.
   */
  @Get('login')
  @UseGuards(AccountLoginGuard)
  async login(@Query() query: Record<string, unknown>, @Res() res: ServerResponse): Promise<void> {
    const returnTo = isLocalPath(query.returnTo) ? query.returnTo : undefined;
    try {
      const result = await this.logins.begin(readLoginRequest(query), { reuseStoredTokens: false, returnTo });
      if (result.status !== 'pending') throw new LoginError('The login did not start.');
      redirect(res, result.url);
    } catch (error) {
      if (returnTo) redirect(res, returnPath(returnTo, loginErrorMessage(error)));
      else sendPage(res, loginErrorPage(error));
    }
  }

  /** Open to anyone: only the browser that started a login has its `state`. */
  @Get('callback')
  async callback(@Query() query: LoginCallbackQuery, @Res() res: ServerResponse): Promise<void> {
    if (this.panelLogins.owns(query.state)) {
      await this.panelCallback(query, res);
      return;
    }
    // Expired, already used, or never started here: nothing says where it came from, so the panel says it.
    if (!this.logins.isPending(query.state)) {
      redirect(res, returnPath('/', UNKNOWN_LOGIN_MESSAGE));
      return;
    }
    const returnTo = this.logins.returnToOf(query.state);
    if (!returnTo) {
      sendPage(res, await handleLoginCallback(this.logins, query));
      return;
    }
    try {
      if (query.error) throw this.logins.fail(query.state, query.error_description || query.error);
      await this.logins.complete(query.state, query.code);
      redirect(res, returnPath(returnTo));
    } catch (error) {
      redirect(res, returnPath(returnTo, loginErrorMessage(error)));
    }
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
   * Stores the account's tokens, creates its channel, opens the panel session, and sends the browser
   * back to the panel (or shows who logged in). Anyone who logs in gets an account (a generic username
   * the panel asks them to change) and a channel. An account that is also a bot gets its tokens
   * replaced only by a second login that asks for the scopes of every role (transparent when Twitch
   * already has them authorized), so its bot keeps working. When it fails, the panel says why.
   */
  private async panelCallback(query: LoginCallbackQuery, res: ServerResponse): Promise<void> {
    const from = this.panelLogins.returnToOf(query.state) ?? '/';
    try {
      if (query.error) throw this.panelLogins.fail(query.state, query.error_description || query.error);
      const login = await this.panelLogins.complete(query.state, query.code);
      const { identity, returnTo } = login;
      const scopes = await this.logins.getPanelLoginScopes(identity.twitchId);
      const missing = missingScopes(login.tokenIdentity, scopes);
      if (missing.length) {
        if (login.extended) throw new LoginError(`The login did not grant: ${missing.join(', ')}.`);
        redirect(res, this.panelLogins.begin(returnTo, { scopes, extended: true }).url);
        return;
      }
      const { account } = await this.logins.completeBroadcaster(login.tokenIdentity, login.tokens, identity.moderatedTwitchIds);
      res.setHeader('Set-Cookie', this.sessions.cookie(await this.sessions.create(identity, account.id)));
      if (returnTo) {
        redirect(res, returnPath(returnTo));
        return;
      }
      sendPage(res, panelLoginPage(identity.login));
    } catch (error) {
      redirect(res, returnPath(from, loginErrorMessage(error)));
    }
  }
}
