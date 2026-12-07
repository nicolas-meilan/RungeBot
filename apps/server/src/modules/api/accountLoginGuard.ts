import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { normalizeTwitchUsername } from '@twitch-bot/core/utils/twitchUsername';
import { PanelSession, PanelSessions } from './panelSessions';
import { ApiRequest, isLocalRequest, isSameOriginWrite } from './requests';

const text = (value: unknown): string => (typeof value === 'string' ? normalizeTwitchUsername(value) || '' : '');

/** Whether a panel user may start this account login: their own channel, or the bot of their channel. */
const sessionAllowsLogin = (session: PanelSession, request: ApiRequest): boolean => {
  // Following a login by its ID: the ID is a secret only the one who started it has.
  if (request.params?.id !== undefined) return true;
  const { role, username, channel } = ((request.method === 'GET' ? request.query : request.body) ?? {}) as Record<string, unknown>;
  if (role === 'broadcaster') return text(username) === session.login;
  if (role === 'bot') return text(channel) === session.login;
  return false;
};

/**
 * The account logins (which accounts run a channel): from this machine (the CLI and the local
 * browser), or from the panel, for the broadcaster's own account and the bot of their channel.
 */
@Injectable()
export class AccountLoginGuard implements CanActivate {
  constructor(@Inject(PanelSessions) private readonly sessions: PanelSessions) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<ApiRequest>();
    if (!isSameOriginWrite(request)) throw new ForbiddenException('Requests from other sites are not allowed');
    if (isLocalRequest(request)) return true;
    const session = await this.sessions.fromRequest(request);
    if (session && sessionAllowsLogin(session, request)) return true;
    throw new ForbiddenException('Log in to the panel as the broadcaster of the channel first');
  }
}
