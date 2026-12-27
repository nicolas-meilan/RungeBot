import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_BRIDGE_KEY, type DesktopBridge } from '@runge-bot/contracts/desktop';
import type { DeviceLoginState } from '@runge-bot/contracts/deviceLogin';
import type { PanelTelemetry, Session } from '@runge-bot/contracts/session';
import i18n from '../../apps/web/src/i18n';
import { stopPanelTelemetry } from '../../apps/web/src/telemetry/telemetryClient';
import { mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

/** posthog-js, replaced: what the panel sends with statistics on. */
const posthog = vi.hoisted(() => ({
  init: vi.fn(), register: vi.fn(), capture: vi.fn(), captureException: vi.fn(), has_opted_out_capturing: vi.fn(() => false),
}));
vi.mock('posthog-js', () => ({ default: posthog }));
const STATS: PanelTelemetry = {
  enabled: true, key: 'phc_test', host: 'https://eu.i.posthog.com', installationId: 'install-1', accountId: 'account-1',
};

const CHANNEL = '/channels/00000000-0000-4000-8000-000000000001';
const NEW_CHANNEL = { id: '00000000-0000-4000-8000-000000000001', name: 'streamer', access: 'broadcaster', bot: null, broadcasterConnected: true, ready: false } as const;

const pending = (n: number, changes: Partial<Extract<DeviceLoginState, { status: 'pending' }>> = {}) => ({
  status: 'pending' as const,
  userCode: `CODE${n}`,
  verificationUri: `https://www.twitch.tv/activate?public=true&device-code=CODE${n}`,
  expiresAt: Date.now() + 1_800_000,
  again: false,
  ...changes,
});

/** The desktop app's bridge, as its preload script puts it in the window. */
const installBridge = (): DesktopBridge => {
  const bridge: DesktopBridge = {
    version: '9.9.9',
    platform: 'win32',
    startWithSystem: 'switch',
    openExternal: vi.fn(async () => undefined),
    getStartWithSystem: vi.fn(async () => false),
    setStartWithSystem: vi.fn(async () => false),
    openStartupSettings: vi.fn(async () => undefined),
    getUpdate: vi.fn(async () => ({ status: 'none' as const })),
    onUpdate: () => () => undefined,
    installUpdate: vi.fn(async () => undefined),
    cancelUpdate: vi.fn(async () => undefined),
    getTelemetry: vi.fn(async () => true),
    setTelemetry: vi.fn(async () => true),
    getKeepRunningOnClose: vi.fn(async () => true),
    setKeepRunningOnClose: vi.fn(async () => true),
    setUnsavedChanges: vi.fn(async () => undefined),
    onCloseRequested: () => () => undefined,
    confirmClose: vi.fn(async () => undefined),
    setListening: vi.fn(async () => undefined),
    takeListening: vi.fn(async () => null),
  };
  (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY] = bridge;
  return bridge;
};

/**
 * The server's logins with a code: each POST starts the next one (`login-<n>`, code CODE<n>), and each GET of a login
 * answers the next state of `script(n)` (the last one stays).
 */
const mockDeviceLogins = (script: (n: number) => (DeviceLoginState | 404)[]) => {
  const started: unknown[] = [];
  const cancelled: string[] = [];
  const asked = new Map<string, number>();
  network.use(
    http.post('/auth/twitch/device', async ({ request }) => {
      const body = await request.json() as { kind: string; username?: string };
      started.push(body);
      const n = started.length;
      return HttpResponse.json({ id: `login-${n}`, state: pending(n, body.kind === 'account' ? { account: body.username } : {}) });
    }),
    http.get('/auth/twitch/device/:id', ({ params }) => {
      const id = String(params.id);
      const states = script(Number(id.replace('login-', '')));
      const count = asked.get(id) ?? 0;
      asked.set(id, count + 1);
      const state = states[Math.min(count, states.length - 1)];
      return state === 404
        ? HttpResponse.json({ message: 'This login is unknown or expired. Start it again.' }, { status: 404 })
        : HttpResponse.json(state);
    }),
    http.delete('/auth/twitch/device/:id', ({ params }) => {
      cancelled.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { started, cancelled };
};

/** Lets the panel ask the server once more (it asks every 2 seconds). */
const nextPoll = () => act(() => vi.advanceTimersByTimeAsync(2_000));

let assign: ReturnType<typeof vi.fn<(url: string | URL) => void>>;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout'] });
  assign = vi.fn<(url: string | URL) => void>();
  vi.spyOn(window.location, 'assign').mockImplementation(assign);
});

afterEach(async () => {
  stopPanelTelemetry();
  posthog.capture.mockClear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY];
  await i18n.changeLanguage('en');
});

describe('Twitch logins in the desktop app', () => {
  it('logs in to the panel with a code: it opens Twitch in the browser and, once authorized, loads the page again', async () => {
    const bridge = installBridge();
    mockSession(null);
    const logins = mockDeviceLogins(() => [pending(1), { status: 'done', account: 'streamer' }]);
    // Where the panel is (the router's memory history does not move the window's address).
    window.history.pushState({}, '', `${CHANNEL}?tab=x&loginError=old`);
    renderApp(`${CHANNEL}?tab=x&loginError=old`);

    // A button, not a link to Twitch: the app's window never shows Twitch's pages.
    expect(screen.queryByRole('link', { name: 'Log in with Twitch' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Log in with Twitch' }));

    const dialog = await screen.findByRole('dialog', { name: 'Log in with Twitch' });
    expect(await within(dialog).findByText('CODE1')).toBeTruthy();
    expect(logins.started).toEqual([{ kind: 'panel' }]);
    expect(within(dialog).getByText(/We opened Twitch in your browser/)).toBeTruthy();
    await waitFor(() => expect(bridge.openExternal).toHaveBeenCalledWith('https://www.twitch.tv/activate?public=true&device-code=CODE1'));
    expect(bridge.openExternal).toHaveBeenCalledTimes(1);

    await nextPoll();
    expect(within(dialog).getByText('Waiting for you to authorize it…')).toBeTruthy();
    await nextPoll();
    expect(await within(dialog).findByText('Done, you logged in as streamer. Loading…')).toBeTruthy();
    expect(assign).toHaveBeenCalledWith(`${CHANNEL}?tab=x`);
    window.history.pushState({}, '', '/');
    expect(logins.cancelled).toEqual([]);
  });

  it('opens Twitch again, copies the code, and gives the login up with Cancel', async () => {
    const bridge = installBridge();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mockSession(null);
    const logins = mockDeviceLogins(() => [pending(1)]);
    renderApp('/');

    await userEvent.click(await screen.findByRole('button', { name: 'Log in with Twitch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log in with Twitch' });
    await within(dialog).findByText('CODE1');
    expect(within(dialog).getByRole('note').textContent).toContain('Activate your device');
    expect(within(dialog).queryByRole('button', { name: 'Copy link' })).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Open Twitch again' }));
    expect(bridge.openExternal).toHaveBeenCalledTimes(2);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Copy code' }));
    expect(writeText).toHaveBeenCalledWith('CODE1');
    expect(await within(dialog).findByRole('button', { name: 'Copied' })).toBeTruthy();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(logins.cancelled).toEqual(['login-1']);
  });

  it('says why it failed, in the panel\'s language, and tries again with a new code', async () => {
    installBridge();
    await i18n.changeLanguage('es');
    mockSession(null);
    const logins = mockDeviceLogins((n) => (n === 1
      ? [{ status: 'failed', error: 'Twitch did not authorize the panel login: access_denied.' }]
      : [pending(n)]));
    renderApp('/');

    await userEvent.click(await screen.findByRole('button', { name: 'Inicia sesión con Twitch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Inicia sesión con Twitch' });
    await within(dialog).findByText('CODE1');
    await nextPoll();
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Twitch no autorizó el inicio de sesión. Si lo cancelaste, prueba de nuevo.');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Probar de nuevo' }));
    expect(await within(dialog).findByText('CODE2')).toBeTruthy();
    expect(logins.started).toHaveLength(2);
    // The failed one was over: nothing to give up.
    expect(logins.cancelled).toEqual([]);
  });

  it('says so when the login is no longer known (it expired)', async () => {
    installBridge();
    mockSession(null);
    mockDeviceLogins(() => [404]);
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Log in with Twitch' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('CODE1');
    await nextPoll();
    expect((await within(dialog).findByRole('alert')).textContent).toBe('The login expired or was already used. Start it again.');
  });

  it('keeps waiting when the server does not answer once', async () => {
    installBridge();
    mockSession(null);
    mockDeviceLogins(() => [pending(1)]);
    let failures = 1;
    network.use(http.get('/auth/twitch/device/:id', () => {
      if (failures-- > 0) return HttpResponse.error();
      return undefined;
    }));
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Log in with Twitch' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('CODE1');
    await nextPoll();
    await nextPoll();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByText('CODE1')).toBeTruthy();
  });

  it('asks for a second code when the account is also a bot, and opens Twitch for it too', async () => {
    const bridge = installBridge();
    mockSession(null);
    mockDeviceLogins(() => [pending(1, { userCode: 'CODE9', verificationUri: 'https://www.twitch.tv/activate?device-code=CODE9', again: true })]);
    renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: 'Log in with Twitch' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('CODE1');
    await nextPoll();
    expect(await within(dialog).findByText('CODE9')).toBeTruthy();
    expect(within(dialog).getByText(/Your account also runs a bot/)).toBeTruthy();
    await waitFor(() => expect(bridge.openExternal).toHaveBeenLastCalledWith('https://www.twitch.tv/activate?device-code=CODE9'));
  });

  it('logs in a bot that is another account without opening the browser: the person may use their phone', async () => {
    const bridge = installBridge();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    mockSession({ ...SESSION, channels: [NEW_CHANNEL] } as Session, STATS);
    mockStatus({ running: false, online: false, paused: null });
    const logins = mockDeviceLogins(() => [pending(1, { account: 'mybot' }), { status: 'done', account: 'mybot' }]);
    renderApp('/setup');

    await userEvent.type(await screen.findByLabelText('Bot\'s Twitch login'), 'MyBot');
    await userEvent.click(screen.getByRole('button', { name: 'Log in the bot with Twitch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Connect mybot' });
    expect(await within(dialog).findByText('CODE1')).toBeTruthy();
    expect(logins.started).toEqual([{ kind: 'account', role: 'bot', username: 'mybot', channel: 'streamer' }]);
    expect(within(dialog).getByText(/not yours: open/)).toBeTruthy();
    expect(within(dialog).getByText('twitch.tv/activate')).toBeTruthy();
    expect(bridge.openExternal).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith('https://www.twitch.tv/activate?public=true&device-code=CODE1');
    expect(await within(dialog).findByRole('button', { name: 'Link copied' })).toBeTruthy();
    expect(posthog.capture).toHaveBeenCalledWith('device_login_link_copied', {});

    await userEvent.click(within(dialog).getByRole('button', { name: 'Open in this browser' }));
    expect(bridge.openExternal).toHaveBeenCalledWith('https://www.twitch.tv/activate?public=true&device-code=CODE1');
    await nextPoll();
    await nextPoll();
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/setup'));
  });

  it('logs in its own account as the bot like the panel: the browser opens at once', async () => {
    const bridge = installBridge();
    mockSession({ ...SESSION, channels: [NEW_CHANNEL] } as Session);
    mockStatus({ running: false, online: false, paused: null });
    const logins = mockDeviceLogins(() => [pending(1, { account: 'streamer' })]);
    renderApp('/setup');
    await userEvent.type(await screen.findByLabelText('Bot\'s Twitch login'), 'streamer');
    await userEvent.click(screen.getByRole('button', { name: 'Log in the bot with Twitch' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log in with Twitch' });
    await within(dialog).findByText('CODE1');
    expect(logins.started).toEqual([{ kind: 'account', role: 'bot', username: 'streamer', channel: 'streamer' }]);
    await waitFor(() => expect(bridge.openExternal).toHaveBeenCalledTimes(1));
  });

  it('connects the channel of the broadcaster with a code', async () => {
    installBridge();
    mockSession({ ...SESSION, channels: [] } as Session);
    const logins = mockDeviceLogins(() => [pending(1, { account: 'streamer' })]);
    renderApp('/setup');
    await userEvent.click(await screen.findByRole('button', { name: 'Connect with Twitch' }));
    await within(await screen.findByRole('dialog')).findByText('CODE1');
    expect(logins.started).toEqual([{ kind: 'account', role: 'broadcaster', username: 'streamer' }]);
  });

  it('logs in again with a code when permissions are missing, without logging out first', async () => {
    installBridge();
    mockSession();
    mockStatus();
    network.use(http.get('/api/channels/:channelId/login-permissions', () => HttpResponse.json({ missing: ['broadcaster'] })));
    let loggedOut = false;
    network.use(http.post('/api/session/logout', () => { loggedOut = true; return new HttpResponse(null, { status: 204 }); }));
    const logins = mockDeviceLogins(() => [pending(1)]);
    renderApp(CHANNEL);

    await userEvent.click(await screen.findByRole('button', { name: 'Permissions missing' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Log in again' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log in with Twitch' });
    await within(dialog).findByText('CODE1');
    expect(logins.started).toEqual([{ kind: 'panel' }]);
    expect(loggedOut).toBe(false);
  });
});
