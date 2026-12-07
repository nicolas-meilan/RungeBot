import { CallHandler, ExecutionContext, Inject, Injectable, NestInterceptor } from '@nestjs/common';
import { ChannelResource, channelResourceSchema } from '@runge-bot/contracts/events';
import type { AuthorizedPanelChannel as PanelChannel } from './panelAccess';
import type { Observable } from 'rxjs';
import { tap } from 'rxjs';
import { EventBus } from '../../services/eventBus';
import type { ApiRequest } from './requests';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** The part of a channel a route of /api/channels/:channelId/<part>/... changes. */
const resourceOf = (url: string | undefined): ChannelResource | undefined => {
  const [, api, channels, , part] = new URL(url ?? '/', 'http://localhost').pathname.split('/');
  if (api !== 'api' || channels !== 'channels') return undefined;
  const parsed = channelResourceSchema.safeParse(part);
  return parsed.success ? parsed.data : undefined;
};

/** After every change the API makes to a channel, tells the open panels (channel.changed). */
@Injectable()
export class ChannelChangesInterceptor implements NestInterceptor {
  constructor(@Inject(EventBus) private readonly events: EventBus) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ApiRequest & { panelChannel?: PanelChannel }>();
    return next.handle().pipe(tap(() => {
      const channel = request.panelChannel;
      const resource = resourceOf(request.url);
      if (!channel || !resource || READ_METHODS.has(request.method ?? 'GET')) return;
      this.events.publish({ type: 'channel.changed', channelId: channel.databaseId, resource });
    }));
  }
}
