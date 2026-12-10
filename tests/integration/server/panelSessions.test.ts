import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'kysely';
import type { PanelSessionRepository } from '@runge-bot/core/domain/ports';
import { createAccountTokenStore } from '@runge-bot/twitch/auth';
import { readModeratedChannels } from '@runge-bot/twitch/panelLogin';
import logger from '@runge-bot/core/utils/logger';
import type { RunningApplication } from '../../../apps/server/src/index';
import {
  PANEL_MODERATION_REFRESH_MS, PANEL_SESSION_RENEW_MS, PANEL_SESSION_TTL_MS, PanelSessions, type ReadModeratedChannels,
} from '../../../apps/server/src/modules/api/panelSessions';
import { bootApp, getBootedRepos } from '../../helpers/app';
import { useMockNetwork } from '../../helpers/network';
import {
  createSupervisorMock, mockTwitchAccounts, panelLogin, request, startTestServer, stubServerEnv,
} from '../../helpers/server';

const network = useMockNetwork();

const STREAMER = { twitchId: '1001', login: 'streamer', moderatedTwitchIds: ['3003'] };

describe('PanelSessions', () => {
  let db: Awaited<ReturnType<typeof bootApp>>['db'];
  let repository: PanelSessionRepository;
  let now: number;
  let refresh: ReturnType<typeof vi.fn<ReadModeratedChannels>>;
  const clock = () => now;
  const sessions = () => new PanelSessions(repository, refresh, clock);

  beforeEach(async () => {
    ({ db } = await bootApp());
    repository = getBootedRepos().panelSessions;
    now = 1_000_000;
    refresh = vi.fn<ReadModeratedChannels>(async () => ['4004']);
  });

  const userIdOf = async (login: string) => (await getBootedRepos().users.getUserByTwitchUsername(login))!.id;

  it('stores only the hash of the ID, and survives a restart', async () => {
    const created = await sessions().create(STREAMER, await userIdOf('streamer'));
    const { rows } = await sql<{ id_hash: string }>`SELECT id_hash FROM panel_session`.execute(db.kysely);
    expect(rows).toHaveLength(1);
    expect(rows[0].id_hash).not.toBe(created.id);

    // Another instance over the same database: what a restarted server sees.
    await expect(sessions().get(created.id)).resolves.toEqual({
      id: created.id, userId: await userIdOf('streamer'), twitchId: '1001', login: 'streamer',
      moderatedTwitchIds: ['3003'], expiresAt: now + PANEL_SESSION_TTL_MS,
    });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('moves the expiration of a session in use at most once a day, and ends an unused one', async () => {
    const panel = sessions();
    const { id } = await panel.create(STREAMER, await userIdOf('streamer'));
    now += PANEL_SESSION_RENEW_MS - 1;
    await expect(panel.get(id)).resolves.not.toHaveProperty('renewed');

    now += 1;
    const renewed = await panel.get(id);
    expect(renewed).toMatchObject({ renewed: true, expiresAt: now + PANEL_SESSION_TTL_MS });
    expect(panel.cookie(renewed)).toMatch(new RegExp(`^runge_bot_session=${id}; .*Max-Age=${PANEL_SESSION_TTL_MS / 1000}$`));
    await expect(panel.get(id)).resolves.not.toHaveProperty('renewed');

    now += PANEL_SESSION_TTL_MS;
    await expect(panel.get(id)).resolves.toBeUndefined();
    expect(logger.info).toHaveBeenCalledWith('The panel session of streamer expired.');
    const { rows } = await sql<{ count: number }>`SELECT COUNT(*) AS count FROM panel_session`.execute(db.kysely);
    expect(rows[0].count).toBe(0);
  });

  it("reads the moderated channels again every hour, with the account's tokens", async () => {
    const panel = sessions();
    const { id } = await panel.create(STREAMER, await userIdOf('streamer'));
    now += PANEL_MODERATION_REFRESH_MS - 1;
    await expect(panel.get(id)).resolves.toMatchObject({ moderatedTwitchIds: ['3003'] });
    expect(refresh).not.toHaveBeenCalled();

    now += 1;
    const [first, second] = await Promise.all([panel.get(id), panel.get(id)]);
    expect(first).toMatchObject({ moderatedTwitchIds: ['4004'] });
    expect(second).toMatchObject({ moderatedTwitchIds: ['4004'] });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith({ twitchId: '1001', twitchUsername: 'streamer' });

    now += PANEL_MODERATION_REFRESH_MS;
    await sessions().get(id);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('ends the session when the account can no longer use the panel', async () => {
    const panel = sessions();
    const { id } = await panel.create(STREAMER, await userIdOf('streamer'));
    refresh.mockResolvedValueOnce(undefined);
    now += PANEL_MODERATION_REFRESH_MS;
    await expect(panel.get(id)).resolves.toBeUndefined();
    await expect(sessions().get(id)).resolves.toBeUndefined();
  });

  it('keeps the session and its channels while Twitch does not answer, and tries again a minute later', async () => {
    const panel = sessions();
    const { id } = await panel.create(STREAMER, await userIdOf('streamer'));
    refresh.mockRejectedValueOnce(new Error('Twitch is down'));
    now += PANEL_MODERATION_REFRESH_MS;
    await expect(panel.get(id)).resolves.toMatchObject({ moderatedTwitchIds: ['3003'] });
    await expect(panel.get(id)).resolves.toMatchObject({ moderatedTwitchIds: ['3003'] });
    expect(refresh).toHaveBeenCalledTimes(1);

    now += 60_000;
    await expect(panel.get(id)).resolves.toMatchObject({ moderatedTwitchIds: ['4004'] });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('ends on logout and with its account', async () => {
    const panel = sessions();
    const first = await panel.create(STREAMER, await userIdOf('streamer'));
    await panel.delete(first.id);
    await expect(panel.get(first.id)).resolves.toBeUndefined();
    expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('A panel session cookie matched no session'));

    const second = await panel.create(STREAMER, await userIdOf('streamer'));
    await sql`DELETE FROM "user" WHERE twitch_username = 'streamer'`.execute(db.kysely);
    await expect(panel.get(second.id)).resolves.toBeUndefined();
  });

  it('deletes the expired sessions when it creates one', async () => {
    const panel = sessions();
    await panel.create(STREAMER, await userIdOf('streamer'));
    now += PANEL_SESSION_TTL_MS;
    await panel.create(STREAMER, await userIdOf('streamer'));
    const { rows } = await sql<{ count: number }>`SELECT COUNT(*) AS count FROM panel_session`.execute(db.kysely);
    expect(rows[0].count).toBe(1);
  });

});

describe('readModeratedChannels', () => {
  const MOD = { twitchId: '4004', twitchUsername: 'moddy' };
  const storeTokens = (twitchId: string, login: string, code: string) => getBootedRepos().tokens.saveAccountTokens(
    { user_id: twitchId, login }, { access_token: `${code}-a`, refresh_token: `${code}-r` },
  );
  const read = (account: typeof MOD) => readModeratedChannels(createAccountTokenStore(getBootedRepos()), account);

  beforeEach(async () => {
    stubServerEnv();
    await bootApp();
    mockTwitchAccounts(network, {
      mod: { user_id: '4004', login: 'moddy', moderates: ['1001'], scopes: ['user:read:moderated_channels'] },
      noscope: { user_id: '5005', login: 'x', scopes: [] },
    });
  });

  it("reads the moderated channels with the account's stored tokens", async () => {
    await storeTokens('4004', 'moddy', 'mod');
    await expect(read(MOD)).resolves.toEqual(['1001']);
  });

  it('says the account can no longer use the panel without usable tokens or without the scope', async () => {
    await expect(read(MOD)).resolves.toBeUndefined();
    await storeTokens('4004', 'moddy', 'revoked');
    await expect(read(MOD)).resolves.toBeUndefined();
    await storeTokens('5005', 'x', 'noscope');
    await expect(read({ twitchId: '5005', twitchUsername: 'x' })).resolves.toBeUndefined();
  });
});

describe('panel sessions through the server', () => {
  let application: RunningApplication | undefined;
  let db: Awaited<ReturnType<typeof bootApp>>['db'];

  beforeEach(async () => {
    stubServerEnv();
    ({ db } = await bootApp());
    mockTwitchAccounts(network, { streamer: { user_id: '1001', login: 'streamer' } });
  });

  afterEach(async () => {
    await application?.stop();
    application = undefined;
    vi.doUnmock('../../../apps/server/src/runtime/botSupervisor');
  });

  it('sends the cookie again once a day while the session is used', async () => {
    const started = await startTestServer(createSupervisorMock());
    application = started.application;
    const cookie = await panelLogin(started.url, 'streamer');
    const fresh = await request(started.url, '/api/session', { cookie });
    expect(fresh.headers['set-cookie']).toBeUndefined();

    await sql`UPDATE panel_session SET last_seen_at = last_seen_at - ${PANEL_SESSION_RENEW_MS}`.execute(db.kysely);
    const renewed = await request(started.url, '/api/session', { cookie });
    expect(renewed.status).toBe(200);
    expect(String(renewed.headers['set-cookie']?.[0])).toMatch(new RegExp(`^${cookie}; Path=/; HttpOnly; SameSite=Strict; Max-Age=\\d+$`));
  });

  it('keeps a session after the server restarts', async () => {
    let started = await startTestServer(createSupervisorMock());
    application = started.application;
    const cookie = await panelLogin(started.url, 'streamer');
    await application.stop();

    started = await startTestServer(createSupervisorMock());
    application = started.application;
    await expect(request(started.url, '/api/session', { cookie })).resolves.toMatchObject({
      status: 200, body: { user: { login: 'streamer' } },
    });
  });
});
