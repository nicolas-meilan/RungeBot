import type { IncomingMessage } from 'http';
import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Only answers requests from this machine. The login routes change which accounts run a channel and
 * have no panel auth yet (B9); their redirect goes to localhost anyway.
 */
@Injectable()
export class LocalRequestsGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<IncomingMessage>();
    if (!LOOPBACK_ADDRESSES.has(request.socket.remoteAddress ?? '')) {
      throw new ForbiddenException('Only available from this machine');
    }
    return true;
  }
}
