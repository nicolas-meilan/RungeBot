import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { LocalRequestsGuard } from '../../../apps/server/src/modules/api/localRequestsGuard';

const from = (remoteAddress: string | undefined) => ({
  switchToHttp: () => ({ getRequest: () => ({ socket: { remoteAddress } }) }),
}) as unknown as ExecutionContext;

describe('LocalRequestsGuard', () => {
  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('lets requests from %s through', (address) => {
    expect(new LocalRequestsGuard().canActivate(from(address))).toBe(true);
  });

  it.each(['192.168.0.10', '::ffff:10.0.0.2', undefined])('refuses requests from %s', (address) => {
    expect(() => new LocalRequestsGuard().canActivate(from(address))).toThrow('Only available from this machine');
  });
});
