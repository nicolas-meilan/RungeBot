import {
  CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Inject, Injectable, SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import type { ServerResponse } from 'http';
import { Reflector } from '@nestjs/core';
import type { ChannelAccess } from '@runge-bot/contracts/session';
import logger from '@runge-bot/core/utils/logger';
import { ChannelActivity } from './channelActivity';
import { PanelAccess } from './panelAccess';
import type { AuthorizedPanelChannel } from './panelAccess';
import { PanelSession, PanelSessions } from './panelSessions';
import { ApiRequest, isSameOriginWrite } from './requests';

const REQUIRED_ACCESS = 'panel:requiredAccess';

/** Only the broadcaster may use this route (by default the channel's panel moderators may too). */
export const BroadcasterOnly = () => SetMetadata(REQUIRED_ACCESS, 'broadcaster' satisfies ChannelAccess);

type PanelRequest = ApiRequest & { panelChannel?: AuthorizedPanelChannel };

/**
 * The panel's auth: a session cookie (401 without one), writes only from pages of this server, and,
 * on routes with :channelId, access to that channel (403 otherwise, also for unknown channels).
 */
@Injectable()
export class PanelGuard implements CanActivate {
  constructor(
    @Inject(PanelSessions) private readonly sessions: PanelSessions,
    @Inject(PanelAccess) private readonly access: PanelAccess,
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ChannelActivity) private readonly activity: ChannelActivity,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<PanelRequest>();
    if (!isSameOriginWrite(request)) throw new ForbiddenException('Requests from other sites are not allowed');
    const session = await this.sessions.fromRequest(request);
    if (!session) throw new UnauthorizedException('Log in to the panel first');
    request.panelSession = session;
    // A session in use keeps its cookie as long as the session.
    if (session.renewed) context.switchToHttp().getResponse<ServerResponse>().setHeader('Set-Cookie', this.sessions.cookie(session));

    const rawChannelId = request.params?.channelId;
    if (rawChannelId === undefined) return true;
    const channel = await this.access.accessTo(session, rawChannelId);
    if (!channel) throw new ForbiddenException('You cannot manage this channel');
    const required = this.reflector.getAllAndOverride<ChannelAccess | undefined>(REQUIRED_ACCESS, [context.getHandler(), context.getClass()]);
    if (required === 'broadcaster' && channel.access !== 'broadcaster') {
      throw new ForbiddenException('Only the broadcaster can do this');
    }
    request.panelChannel = channel;
    // Panel use keeps the channel active; it never delays or fails the request.
    this.activity.record(channel.databaseId).catch((error: unknown) => logger.error(`Could not record the activity of ${channel.name}:`, error));
    return true;
  }
}

/** The panel session the PanelGuard found. */
export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): PanelSession => context.switchToHttp().getRequest<PanelRequest>().panelSession!,
);

/** The channel of :channelId, already checked by the PanelGuard. */
export const CurrentChannel = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthorizedPanelChannel => context.switchToHttp().getRequest<PanelRequest>().panelChannel!,
);
